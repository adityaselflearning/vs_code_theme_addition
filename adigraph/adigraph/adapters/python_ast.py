"""Deterministic Python 3 stdlib AST adapter producing AdiGraph Universal IR."""

from __future__ import annotations

import ast
import os
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from ..schema import (
    BlueprintAttribute,
    BlueprintEdge,
    BlueprintMethod,
    BlueprintNode,
    BlueprintParam,
    NodeKind,
    Visibility,
)
from .base import AdapterScanResult, LanguageAdapter

KNOWN_EXTERNAL_BASES = {
    "object",
    "ABC",
    "ABCMeta",
    "Protocol",
    "Enum",
    "IntEnum",
    "StrEnum",
    "Flag",
    "IntFlag",
    "Exception",
    "BaseException",
    "BaseModel",
    "TypedDict",
    "NamedTuple",
    "Generic",
}


def visibility_of(name: str) -> tuple[Visibility, bool]:
    """Return UML visibility symbol (+/#/-) and whether name is a dunder."""
    if name.startswith("__") and name.endswith("__") and len(name) > 4:
        return "+", True
    if name.startswith("__"):
        return "-", False
    if name.startswith("_"):
        return "#", False
    return "+", False


def unparse_expr(node: ast.AST | None) -> str:
    """Safely convert an AST expression node to string."""
    if node is None:
        return ""
    try:
        return ast.unparse(node)
    except Exception:
        return ""


def first_paragraph(doc: str | None, max_len: int = 360) -> str:
    """Extract a concise summary from a docstring."""
    if not doc:
        return ""
    cleaned = " ".join(line.strip() for line in doc.strip().splitlines() if line.strip())
    if len(cleaned) > max_len:
        return cleaned[: max_len - 3].rstrip() + "..."
    return cleaned


def extract_candidate_names(node: ast.AST | None) -> list[str]:
    """Recursively collect type/symbol names referenced in an AST annotation or expression."""
    if node is None:
        return []
    if isinstance(node, ast.Name):
        return [node.id]
    if isinstance(node, ast.Attribute):
        full = unparse_expr(node)
        parts = [full] if full else []
        parts.append(node.attr)
        return parts
    if isinstance(node, ast.Subscript):
        return extract_candidate_names(node.value) + extract_candidate_names(node.slice)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        return extract_candidate_names(node.left) + extract_candidate_names(node.right)
    if isinstance(node, (ast.Tuple, ast.List, ast.Set)):
        out: list[str] = []
        for elt in node.elts:
            out.extend(extract_candidate_names(elt))
        return out
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        try:
            parsed = ast.parse(node.value, mode="eval")
            return extract_candidate_names(parsed.body)
        except Exception:
            return [node.value.strip()]
    if isinstance(node, ast.Call):
        return extract_candidate_names(node.func)
    return []


def compute_module_name(rel_posix: str) -> tuple[str, str]:
    """Convert relative POSIX path to (module_name, top_package)."""
    parts = [p for p in rel_posix.split("/") if p]
    if not parts:
        return "root", "(root)"
    if parts[-1] == "__init__.py":
        mod_parts = parts[:-1] or ["__init__"]
    elif parts[-1].endswith(".py"):
        mod_parts = parts[:-1] + [parts[-1][:-3]]
    else:
        mod_parts = parts

    module = ".".join(mod_parts)
    package = parts[0] if len(parts) > 1 else "(root)"
    return module, package


def resolve_relative_module(current_module: str, is_init: bool, level: int, target: str | None) -> str:
    """Resolve a Python relative import to an absolute dotted module path."""
    parts = current_module.split(".")
    if not is_init:
        parts = parts[:-1]
    up = max(0, level - 1)
    if up > 0:
        parts = parts[:-up] if up <= len(parts) else []
    if target:
        parts.extend(target.split("."))
    return ".".join(p for p in parts if p)


@dataclass
class _RawClassRecord:
    id: str
    name: str
    module: str
    package: str
    file: str
    abs_path: str
    line: int
    end_line: int
    docstring: str
    imports: dict[str, str]
    base_exprs: list[ast.expr]
    decorators: list[str]
    attributes: list[BlueprintAttribute] = field(default_factory=list)
    methods: list[BlueprintMethod] = field(default_factory=list)
    comp_candidates: list[tuple[str, ast.AST]] = field(default_factory=list)
    dep_candidates: list[tuple[str, ast.AST]] = field(default_factory=list)
    has_abstract_method: bool = False


def collect_imports(tree: ast.Module, current_module: str, is_init: bool) -> dict[str, str]:
    """Map local imported symbol/alias -> dotted target path."""
    imports: dict[str, str] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                local = alias.asname or alias.name.split(".")[0]
                imports[local] = alias.name if alias.asname else alias.name.split(".")[0]
                if not alias.asname and "." in alias.name:
                    imports[alias.name] = alias.name
        elif isinstance(node, ast.ImportFrom):
            if node.level and node.level > 0:
                base_mod = resolve_relative_module(current_module, is_init, node.level, node.module)
            else:
                base_mod = node.module or ""
            for alias in node.names:
                if alias.name == "*":
                    continue
                local = alias.asname or alias.name
                target = f"{base_mod}.{alias.name}" if base_mod else alias.name
                imports[local] = target
    return imports


def parse_method(
    fn: ast.FunctionDef | ast.AsyncFunctionDef,
) -> tuple[BlueprintMethod, list[BlueprintAttribute], list[tuple[str, ast.AST]], list[tuple[str, ast.AST]], bool]:
    """Extract method metadata, self.* composition candidates, and dependency candidates."""
    vis, is_dunder = visibility_of(fn.name)
    decorators = [unparse_expr(d) for d in fn.decorator_list]
    is_abstract = any("abstractmethod" in d for d in decorators)
    is_property = any(d == "property" or d.endswith(".setter") for d in decorators)
    is_classmethod = "classmethod" in decorators
    is_staticmethod = "staticmethod" in decorators

    params: list[BlueprintParam] = []
    dep_candidates: list[tuple[str, ast.AST]] = []
    comp_candidates: list[tuple[str, ast.AST]] = []

    all_args = list(fn.args.posonlyargs) + list(fn.args.args) + list(fn.args.kwonlyargs)
    for idx, arg in enumerate(all_args):
        if idx == 0 and arg.arg in ("self", "cls") and not is_staticmethod:
            continue
        ann = unparse_expr(arg.annotation)
        params.append(BlueprintParam(name=arg.arg, type=ann))
        if arg.annotation is not None:
            dep_candidates.append((f"{fn.name}({arg.arg})", arg.annotation))

    if fn.args.vararg:
        ann = unparse_expr(fn.args.vararg.annotation)
        params.append(BlueprintParam(name=f"*{fn.args.vararg.arg}", type=ann))
    if fn.args.kwarg:
        ann = unparse_expr(fn.args.kwarg.annotation)
        params.append(BlueprintParam(name=f"**{fn.args.kwarg.arg}", type=ann))

    ret_type = unparse_expr(fn.returns)
    if fn.returns is not None:
        dep_candidates.append((f"{fn.name}()", fn.returns))

    self_attrs: list[BlueprintAttribute] = []
    seen_self_attrs: set[str] = set()

    stack: list[ast.AST] = list(fn.body)
    while stack:
        stmt = stack.pop(0)
        if isinstance(stmt, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            continue

        if isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Attribute):
            if isinstance(stmt.target.value, ast.Name) and stmt.target.value.id == "self":
                attr_name = stmt.target.attr
                attr_type = unparse_expr(stmt.annotation)
                if attr_name not in seen_self_attrs:
                    seen_self_attrs.add(attr_name)
                    avis, _ = visibility_of(attr_name)
                    self_attrs.append(BlueprintAttribute(name=attr_name, type=attr_type, visibility=avis))
                comp_candidates.append((attr_name, stmt.annotation))
                if stmt.value is not None:
                    comp_candidates.append((attr_name, stmt.value))

        elif isinstance(stmt, ast.Assign):
            for tgt in stmt.targets:
                if (
                    isinstance(tgt, ast.Attribute)
                    and isinstance(tgt.value, ast.Name)
                    and tgt.value.id == "self"
                ):
                    attr_name = tgt.attr
                    inferred = ""
                    if isinstance(stmt.value, ast.Call):
                        inferred = unparse_expr(stmt.value.func)
                        comp_candidates.append((attr_name, stmt.value.func))
                    elif isinstance(stmt.value, ast.Name):
                        for p in params:
                            if p.name == stmt.value.id and p.type:
                                inferred = p.type
                                break
                    if attr_name not in seen_self_attrs:
                        seen_self_attrs.add(attr_name)
                        avis, _ = visibility_of(attr_name)
                        self_attrs.append(BlueprintAttribute(name=attr_name, type=inferred, visibility=avis))

        for child in ast.walk(stmt):
            if isinstance(child, ast.Call):
                dep_candidates.append((fn.name, child.func))

        for child_stmt in ast.iter_child_nodes(stmt):
            if isinstance(child_stmt, (ast.stmt, ast.excepthandler)):
                stack.append(child_stmt)

    method_info = BlueprintMethod(
        name=fn.name,
        visibility=vis,
        is_dunder=is_dunder,
        is_async=isinstance(fn, ast.AsyncFunctionDef),
        is_abstract=is_abstract,
        is_property=is_property,
        is_class_method=is_classmethod,
        is_static_method=is_staticmethod,
        params=params,
        return_type=ret_type,
        decorators=decorators,
        line=fn.lineno,
    )
    return method_info, self_attrs, comp_candidates, dep_candidates, is_abstract


class PythonAstAdapter(LanguageAdapter):
    """Python 3 stdlib AST scanner implementing LanguageAdapter."""

    language = "python"
    extensions = (".py",)

    def scan_files(self, root_abs: str, files: list[str]) -> AdapterScanResult:
        result = AdapterScanResult(language=self.language)
        raw_classes: list[_RawClassRecord] = []

        for fpath in files:
            rel_posix = os.path.relpath(fpath, root_abs).replace(os.sep, "/")
            result.files_scanned += 1
            try:
                with open(fpath, "r", encoding="utf-8") as fh:
                    source = fh.read()
                tree = ast.parse(source, filename=rel_posix)
            except (SyntaxError, UnicodeDecodeError, OSError) as exc:
                result.errors.append({"file": rel_posix, "error": str(exc)})
                continue

            is_init = os.path.basename(fpath) == "__init__.py"
            module, package = compute_module_name(rel_posix)
            file_imports = collect_imports(tree, module, is_init)

            def visit_class_nodes(stmts: list[ast.stmt], parent_qual: str) -> None:
                for node in stmts:
                    if not isinstance(node, ast.ClassDef):
                        continue
                    cls_id = f"{parent_qual}.{node.name}" if parent_qual else node.name
                    decorators = [unparse_expr(d) for d in node.decorator_list]
                    rec = _RawClassRecord(
                        id=cls_id,
                        name=node.name,
                        module=module,
                        package=package,
                        file=rel_posix,
                        abs_path=os.path.abspath(fpath),
                        line=node.lineno,
                        end_line=getattr(node, "end_lineno", node.lineno),
                        docstring=first_paragraph(ast.get_docstring(node)),
                        imports=file_imports,
                        base_exprs=list(node.bases),
                        decorators=decorators,
                    )

                    attr_map: dict[str, BlueprintAttribute] = {}

                    for item in node.body:
                        if isinstance(item, ast.AnnAssign) and isinstance(item.target, ast.Name):
                            aname = item.target.id
                            atype = unparse_expr(item.annotation)
                            avis, _ = visibility_of(aname)
                            attr_map[aname] = BlueprintAttribute(
                                name=aname, type=atype, visibility=avis, is_static=True
                            )
                            rec.comp_candidates.append((aname, item.annotation))
                            if item.value is not None:
                                rec.comp_candidates.append((aname, item.value))
                        elif isinstance(item, ast.Assign):
                            for tgt in item.targets:
                                if isinstance(tgt, ast.Name):
                                    aname = tgt.id
                                    if aname.startswith("__") and aname.endswith("__"):
                                        continue
                                    inferred = ""
                                    if isinstance(item.value, ast.Call):
                                        inferred = unparse_expr(item.value.func)
                                        rec.comp_candidates.append((aname, item.value.func))
                                    avis, _ = visibility_of(aname)
                                    attr_map.setdefault(
                                        aname,
                                        BlueprintAttribute(
                                            name=aname, type=inferred, visibility=avis, is_static=True
                                        ),
                                    )
                        elif isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)):
                            m_info, self_attrs, comps, deps, is_abs = parse_method(item)
                            if is_abs:
                                rec.has_abstract_method = True
                            for sa in self_attrs:
                                existing = attr_map.get(sa.name)
                                if existing is None or (not existing.type and sa.type):
                                    attr_map[sa.name] = sa
                            rec.methods.append(m_info)
                            rec.comp_candidates.extend(comps)
                            rec.dep_candidates.extend(deps)
                        elif isinstance(item, ast.ClassDef):
                            visit_class_nodes([item], cls_id)

                    rec.attributes = list(attr_map.values())
                    raw_classes.append(rec)

            visit_class_nodes(tree.body, module)

        classes_by_id: dict[str, _RawClassRecord] = {c.id: c for c in raw_classes}
        classes_by_short: dict[str, list[str]] = defaultdict(list)
        protocol_ids: set[str] = set()
        for c in raw_classes:
            classes_by_short[c.name].append(c.id)
            for b in c.base_exprs:
                if unparse_expr(b).split(".")[-1] == "Protocol":
                    protocol_ids.add(c.id)

        def resolve_symbol(candidate: str, rec: _RawClassRecord) -> str | None:
            if not candidate:
                return None
            if candidate in classes_by_id:
                return candidate
            same_mod = f"{rec.module}.{candidate}"
            if same_mod in classes_by_id:
                return same_mod
            if candidate in rec.imports:
                mapped = rec.imports[candidate]
                if mapped in classes_by_id:
                    return mapped
                short_tail = mapped.split(".")[-1]
                if short_tail in classes_by_short and len(classes_by_short[short_tail]) == 1:
                    return classes_by_short[short_tail][0]
            if "." in candidate:
                head, tail = candidate.split(".", 1)
                if head in rec.imports:
                    joined = f"{rec.imports[head]}.{tail}"
                    if joined in classes_by_id:
                        return joined
                suffix = f".{candidate}"
                matches = [cid for cid in classes_by_id if cid.endswith(suffix)]
                if len(matches) == 1:
                    return matches[0]
            short = candidate.split(".")[-1]
            if short in classes_by_short and len(classes_by_short[short]) == 1:
                return classes_by_short[short][0]
            return None

        edge_labels: dict[tuple[str, str, str], set[str]] = defaultdict(set)

        for rec in raw_classes:
            result.packages.add(rec.package)
            internal_bases: list[str] = []
            implements_list: list[str] = []
            external_bases: list[str] = []

            for base_expr in rec.base_exprs:
                base_str = unparse_expr(base_expr)
                if not base_str:
                    continue
                resolved_id = None
                for cand in extract_candidate_names(base_expr):
                    resolved_id = resolve_symbol(cand, rec)
                    if resolved_id and resolved_id != rec.id:
                        break
                    resolved_id = None
                if resolved_id:
                    if resolved_id in protocol_ids:
                        if resolved_id not in implements_list:
                            implements_list.append(resolved_id)
                        edge_labels[(rec.id, resolved_id, "implementation")].add("implements")
                    else:
                        if resolved_id not in internal_bases:
                            internal_bases.append(resolved_id)
                        edge_labels[(rec.id, resolved_id, "inheritance")].add("inherits")
                else:
                    if base_str not in external_bases:
                        external_bases.append(base_str)

            all_bases_set = set(internal_bases) | set(implements_list)

            comp_targets: set[str] = set()
            for label, expr in rec.comp_candidates:
                for cand in extract_candidate_names(expr):
                    target_id = resolve_symbol(cand, rec)
                    if target_id and target_id != rec.id and target_id not in all_bases_set:
                        edge_labels[(rec.id, target_id, "composition")].add(label)
                        comp_targets.add(target_id)

            for label, expr in rec.dep_candidates:
                for cand in extract_candidate_names(expr):
                    target_id = resolve_symbol(cand, rec)
                    if (
                        target_id
                        and target_id != rec.id
                        and target_id not in all_bases_set
                        and target_id not in comp_targets
                    ):
                        edge_labels[(rec.id, target_id, "dependency")].add(label)

            stereotypes: list[str] = []
            ext_short = {b.split(".")[-1] for b in external_bases}
            node_kind: NodeKind = "class"

            if any("dataclass" in d for d in rec.decorators):
                stereotypes.append("dataclass")
            if rec.has_abstract_method or "ABC" in ext_short or "ABCMeta" in ext_short:
                stereotypes.append("abstract")
            if "Protocol" in ext_short:
                stereotypes.append("protocol")
                node_kind = "protocol"
            if ext_short & {"Enum", "IntEnum", "StrEnum", "Flag", "IntFlag"}:
                stereotypes.append("enum")
                node_kind = "enum"
            if ext_short & {"Exception", "BaseException"}:
                stereotypes.append("exception")
                node_kind = "exception"
            if len(rec.base_exprs) > 1:
                result.multi_inheritance_count += 1

            node_obj = BlueprintNode(
                id=rec.id,
                name=rec.name,
                language=self.language,
                kind=node_kind,
                module=rec.module,
                package=rec.package,
                file=rec.file,
                abs_path=rec.abs_path,
                line=rec.line,
                end_line=rec.end_line,
                docstring=rec.docstring,
                bases=internal_bases,
                implements=implements_list,
                external_bases=external_bases,
                base_count=len(rec.base_exprs),
                is_multiple_inheritance=len(rec.base_exprs) > 1,
                stereotypes=stereotypes,
                decorators=rec.decorators,
                attributes=rec.attributes,
                methods=rec.methods,
            )
            result.nodes.append(node_obj.to_dict())

        for (src, tgt, kind), labels in sorted(edge_labels.items()):
            sorted_labels = sorted(labels)
            if len(sorted_labels) > 3:
                label_str = ", ".join(sorted_labels[:3]) + f" (+{len(sorted_labels) - 3})"
            else:
                label_str = ", ".join(sorted_labels)
            edge_obj = BlueprintEdge(
                id=f"{src}->{tgt}:{kind}",
                source=src,
                target=tgt,
                kind=kind,  # type: ignore[arg-type]
                label=label_str,
            )
            result.edges.append(edge_obj.to_dict())

        return result
