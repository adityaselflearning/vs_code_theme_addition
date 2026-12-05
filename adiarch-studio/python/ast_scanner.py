#!/usr/bin/env python3
"""Deterministic Python AST scanner for HUD Coder Blueprint & Mermaid UML generation."""

from __future__ import annotations

import ast
import json
import os
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

DEFAULT_EXCLUDES = {
    ".git",
    ".hg",
    ".svn",
    ".venv",
    "venv",
    "env",
    ".env",
    "__pycache__",
    "node_modules",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
    ".tox",
    "dist",
    "build",
    "out",
    "site-packages",
}

KNOWN_EXTERNAL_BASES = {
    "object",
    "ABC",
    "ABCMeta",
    "Protocol",
    "Enum",
    "IntEnum",
    "StrEnum",
    "Exception",
    "BaseException",
    "BaseModel",
    "TypedDict",
    "NamedTuple",
    "Generic",
}


def visibility_of(name: str) -> tuple[str, bool]:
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
        # Forward-reference string annotation e.g. "UserRepo" or "list[OrderItem]"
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
class RawClassRecord:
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
    attributes: list[dict[str, Any]] = field(default_factory=list)
    methods: list[dict[str, Any]] = field(default_factory=list)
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


def parse_method(fn: ast.FunctionDef | ast.AsyncFunctionDef) -> tuple[dict[str, Any], list[tuple[str, ast.AST]], list[tuple[str, ast.AST]], bool]:
    """Extract method metadata, self.* composition candidates, and dependency candidates."""
    vis, is_dunder = visibility_of(fn.name)
    decorators = [unparse_expr(d) for d in fn.decorator_list]
    is_abstract = any("abstractmethod" in d for d in decorators)
    is_property = any(d == "property" or d.endswith(".setter") for d in decorators)
    is_classmethod = "classmethod" in decorators
    is_staticmethod = "staticmethod" in decorators

    params: list[dict[str, str]] = []
    dep_candidates: list[tuple[str, ast.AST]] = []
    comp_candidates: list[tuple[str, ast.AST]] = []

    all_args = list(fn.args.posonlyargs) + list(fn.args.args) + list(fn.args.kwonlyargs)
    for idx, arg in enumerate(all_args):
        if idx == 0 and arg.arg in ("self", "cls") and not is_staticmethod:
            continue
        ann = unparse_expr(arg.annotation)
        params.append({"name": arg.arg, "type": ann})
        if arg.annotation is not None:
            dep_candidates.append((f"{fn.name}({arg.arg})", arg.annotation))

    if fn.args.vararg:
        ann = unparse_expr(fn.args.vararg.annotation)
        params.append({"name": f"*{fn.args.vararg.arg}", "type": ann})
    if fn.args.kwarg:
        ann = unparse_expr(fn.args.kwarg.annotation)
        params.append({"name": f"**{fn.args.kwarg.arg}", "type": ann})

    ret_type = unparse_expr(fn.returns)
    if fn.returns is not None:
        dep_candidates.append((f"{fn.name}()", fn.returns))

    self_attrs: list[dict[str, Any]] = []
    seen_self_attrs: set[str] = set()

    # Walk method body excluding nested class/function definitions
    stack: list[ast.AST] = list(fn.body)
    while stack:
        stmt = stack.pop(0)
        if isinstance(stmt, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            continue

        # self.attr: Type = ...
        if isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Attribute):
            if isinstance(stmt.target.value, ast.Name) and stmt.target.value.id == "self":
                attr_name = stmt.target.attr
                attr_type = unparse_expr(stmt.annotation)
                if attr_name not in seen_self_attrs:
                    seen_self_attrs.add(attr_name)
                    avis, _ = visibility_of(attr_name)
                    self_attrs.append({"name": attr_name, "type": attr_type, "visibility": avis})
                comp_candidates.append((attr_name, stmt.annotation))
                if stmt.value is not None:
                    comp_candidates.append((attr_name, stmt.value))

        # self.attr = OtherClass(...) or self.attr = param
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
                        # Match constructor param type annotation if available
                        for p in params:
                            if p["name"] == stmt.value.id and p["type"]:
                                inferred = p["type"]
                                break
                    if attr_name not in seen_self_attrs:
                        seen_self_attrs.add(attr_name)
                        avis, _ = visibility_of(attr_name)
                        self_attrs.append({"name": attr_name, "type": inferred, "visibility": avis})

        # Direct calls/instantiations inside method body -> dependency candidates
        for child in ast.walk(stmt):
            if isinstance(child, ast.Call):
                dep_candidates.append((fn.name, child.func))

        for child_stmt in ast.iter_child_nodes(stmt):
            if isinstance(child_stmt, (ast.stmt, ast.excepthandler)):
                stack.append(child_stmt)

    method_info = {
        "name": fn.name,
        "visibility": vis,
        "isDunder": is_dunder,
        "isAsync": isinstance(fn, ast.AsyncFunctionDef),
        "isAbstract": is_abstract,
        "isProperty": is_property,
        "isClassMethod": is_classmethod,
        "isStaticMethod": is_staticmethod,
        "params": params,
        "returnType": ret_type,
        "decorators": decorators,
        "line": fn.lineno,
        "_selfAttrs": self_attrs,
    }
    return method_info, comp_candidates, dep_candidates, is_abstract


def scan_repository(root_dir: str, extra_excludes: set[str]) -> dict[str, Any]:
    root_abs = os.path.abspath(root_dir)
    excludes = DEFAULT_EXCLUDES | extra_excludes

    raw_classes: list[RawClassRecord] = []
    errors: list[dict[str, str]] = []
    files_scanned = 0

    for dirpath, dirnames, filenames in os.walk(root_abs):
        # Prune excluded or hidden directories in-place
        dirnames[:] = sorted(
            d for d in dirnames if d not in excludes and not d.startswith(".")
        )
        for fname in sorted(filenames):
            if not fname.endswith(".py"):
                continue
            fpath = os.path.join(dirpath, fname)
            rel_posix = os.path.relpath(fpath, root_abs).replace(os.sep, "/")
            files_scanned += 1
            try:
                with open(fpath, "r", encoding="utf-8") as fh:
                    source = fh.read()
                tree = ast.parse(source, filename=rel_posix)
            except (SyntaxError, UnicodeDecodeError, OSError) as exc:
                errors.append({"file": rel_posix, "error": str(exc)})
                continue

            is_init = fname == "__init__.py"
            module, package = compute_module_name(rel_posix)
            file_imports = collect_imports(tree, module, is_init)

            def visit_class_nodes(stmts: list[ast.stmt], parent_qual: str) -> None:
                for node in stmts:
                    if not isinstance(node, ast.ClassDef):
                        continue
                    cls_id = f"{parent_qual}.{node.name}" if parent_qual else node.name
                    decorators = [unparse_expr(d) for d in node.decorator_list]
                    rec = RawClassRecord(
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

                    attr_map: dict[str, dict[str, Any]] = {}

                    for item in node.body:
                        if isinstance(item, ast.AnnAssign) and isinstance(item.target, ast.Name):
                            aname = item.target.id
                            atype = unparse_expr(item.annotation)
                            avis, _ = visibility_of(aname)
                            attr_map[aname] = {"name": aname, "type": atype, "visibility": avis}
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
                                        {"name": aname, "type": inferred, "visibility": avis},
                                    )
                        elif isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)):
                            m_info, comps, deps, is_abs = parse_method(item)
                            if is_abs:
                                rec.has_abstract_method = True
                            for sa in m_info.pop("_selfAttrs", []):
                                if sa["name"] not in attr_map or (not attr_map[sa["name"]]["type"] and sa["type"]):
                                    attr_map[sa["name"]] = sa
                            rec.methods.append(m_info)
                            rec.comp_candidates.extend(comps)
                            rec.dep_candidates.extend(deps)
                        elif isinstance(item, ast.ClassDef):
                            visit_class_nodes([item], cls_id)

                    rec.attributes = list(attr_map.values())
                    raw_classes.append(rec)

            visit_class_nodes(tree.body, module)

    # Pass 2: Build lookup indices and resolve relationships
    classes_by_id: dict[str, RawClassRecord] = {c.id: c for c in raw_classes}
    classes_by_short: dict[str, list[str]] = defaultdict(list)
    for c in raw_classes:
        classes_by_short[c.name].append(c.id)

    def resolve_symbol(candidate: str, rec: RawClassRecord) -> str | None:
        if not candidate:
            return None
        # 1. Exact ID
        if candidate in classes_by_id:
            return candidate
        # 2. Same module
        same_mod = f"{rec.module}.{candidate}"
        if same_mod in classes_by_id:
            return same_mod
        # 3. Direct import mapping
        if candidate in rec.imports:
            mapped = rec.imports[candidate]
            if mapped in classes_by_id:
                return mapped
            # e.g. from pkg.sub import Mod -> Mod.Class
            short_tail = mapped.split(".")[-1]
            if short_tail in classes_by_short and len(classes_by_short[short_tail]) == 1:
                return classes_by_short[short_tail][0]
        # 4. Dotted prefix imported (e.g. models.User)
        if "." in candidate:
            head, tail = candidate.split(".", 1)
            if head in rec.imports:
                joined = f"{rec.imports[head]}.{tail}"
                if joined in classes_by_id:
                    return joined
            # Suffix match on class ID
            suffix = f".{candidate}"
            matches = [cid for cid in classes_by_id if cid.endswith(suffix)]
            if len(matches) == 1:
                return matches[0]
        # 5. Unique short-name fallback inside repo
        short = candidate.split(".")[-1]
        if short in classes_by_short and len(classes_by_short[short]) == 1:
            return classes_by_short[short][0]
        return None

    edge_labels: dict[tuple[str, str, str], set[str]] = defaultdict(set)
    classes_out: list[dict[str, Any]] = []
    packages_set: set[str] = set()
    multi_inheritance_count = 0

    for rec in raw_classes:
        packages_set.add(rec.package)
        internal_bases: list[str] = []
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
                if resolved_id not in internal_bases:
                    internal_bases.append(resolved_id)
                edge_labels[(rec.id, resolved_id, "inheritance")].add("inherits")
            else:
                if base_str not in external_bases:
                    external_bases.append(base_str)

        # Composition edges
        comp_targets: set[str] = set()
        for label, expr in rec.comp_candidates:
            for cand in extract_candidate_names(expr):
                target_id = resolve_symbol(cand, rec)
                if target_id and target_id != rec.id and target_id not in internal_bases:
                    edge_labels[(rec.id, target_id, "composition")].add(label)
                    comp_targets.add(target_id)

        # Dependency edges (skip if already inheritance or composition to same target)
        for label, expr in rec.dep_candidates:
            for cand in extract_candidate_names(expr):
                target_id = resolve_symbol(cand, rec)
                if (
                    target_id
                    and target_id != rec.id
                    and target_id not in internal_bases
                    and target_id not in comp_targets
                ):
                    edge_labels[(rec.id, target_id, "dependency")].add(label)

        # Stereotypes
        stereotypes: list[str] = []
        ext_short = {b.split(".")[-1] for b in external_bases}
        if any("dataclass" in d for d in rec.decorators):
            stereotypes.append("dataclass")
        if rec.has_abstract_method or "ABC" in ext_short or "ABCMeta" in ext_short:
            stereotypes.append("abstract")
        if "Protocol" in ext_short:
            stereotypes.append("protocol")
        if ext_short & {"Enum", "IntEnum", "StrEnum", "Flag", "IntFlag"}:
            stereotypes.append("enum")
        if ext_short & {"Exception", "BaseException"}:
            stereotypes.append("exception")
        if len(rec.base_exprs) > 1:
            multi_inheritance_count += 1

        classes_out.append(
            {
                "id": rec.id,
                "name": rec.name,
                "module": rec.module,
                "package": rec.package,
                "file": rec.file,
                "absPath": rec.abs_path,
                "line": rec.line,
                "endLine": rec.end_line,
                "docstring": rec.docstring,
                "bases": internal_bases,
                "externalBases": external_bases,
                "baseCount": len(rec.base_exprs),
                "isMultipleInheritance": len(rec.base_exprs) > 1,
                "stereotypes": stereotypes,
                "decorators": rec.decorators,
                "attributes": rec.attributes,
                "methods": rec.methods,
            }
        )

    edges_out: list[dict[str, Any]] = []
    for (src, tgt, kind), labels in sorted(edge_labels.items()):
        sorted_labels = sorted(labels)
        if len(sorted_labels) > 3:
            label_str = ", ".join(sorted_labels[:3]) + f" (+{len(sorted_labels) - 3})"
        else:
            label_str = ", ".join(sorted_labels)
        edges_out.append(
            {
                "id": f"{src}->{tgt}:{kind}",
                "source": src,
                "target": tgt,
                "kind": kind,
                "label": label_str,
            }
        )

    return {
        "root": root_abs,
        "stats": {
            "filesScanned": files_scanned,
            "filesWithErrors": len(errors),
            "classCount": len(classes_out),
            "edgeCount": len(edges_out),
            "multiInheritanceCount": multi_inheritance_count,
        },
        "errors": errors,
        "packages": sorted(packages_set),
        "classes": classes_out,
        "edges": edges_out,
    }


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: ast_scanner.py <root_dir> [--exclude a,b,c]"}))
        return 1

    root_dir = sys.argv[1]
    extra_excludes: set[str] = set()
    if "--exclude" in sys.argv:
        idx = sys.argv.index("--exclude")
        if idx + 1 < len(sys.argv):
            extra_excludes = {
                item.strip() for item in sys.argv[idx + 1].split(",") if item.strip()
            }

    if not os.path.isdir(root_dir):
        print(json.dumps({"error": f"Directory not found: {root_dir}"}))
        return 1

    result = scan_repository(root_dir, extra_excludes)
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
