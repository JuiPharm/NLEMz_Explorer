"""Build a validated NLEM dataset from the official workbook, without changing source text."""
import argparse
import datetime as dt
import hashlib
import json
import re
import uuid
from collections import Counter, defaultdict
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parents[1]
FIELDS = ["group_name","group_desc","subgroup1_name","subgroup1_desc","subgroup2_name","subgroup2_desc","subgroup3_name","subgroup3_desc","no","generic_name","dosage","strength_salt","บัญชีย่อยเดิม","บัญชีย่อยใหม่","เงื่อนไข","คำเตือน/ข้อควรระวัง","หมายเหตุ","อื่นๆ","ประกาศราชกิจจาฯ","change_code","change_detail"]
IDENTITY = ["generic_name","dosage","strength_salt","group_name","subgroup1_name","subgroup2_name","subgroup3_name"]
CODE_HEADERS = ["รหัส","รหัสย่อย","ชื่อเต็ม","ความหมาย","หมายเหตุ"]
OLD = {"ก","ข","ค","ง","จ(1)","จ(2)"}
NEW = {"b","s","ex","R1","R2"}
MISSING = {"","-","–","—"}
def clean(v):
    if v is None: return ""
    return re.sub(r"\s+", " ", str(v)).strip()
def present(v): return clean(v) not in MISSING
def codes(v): return list(dict.fromkeys(x.strip() for x in v.split(",") if present(x)))
def signature(r, keys=FIELDS): return tuple(clean(r.get(k)) for k in keys)
def read_json(p, default):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default
def get_source(path):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        sheets = [s for s in wb if list(next(s.values, ())) == FIELDS]
        if len(sheets)!=1 or "Code" not in wb.sheetnames:
            raise ValueError("Expected exactly one medication sheet with the 21 approved headers, and Code sheet")
        cs = wb["Code"]
        if list(next(cs.values)) != CODE_HEADERS: raise ValueError("Unexpected Code sheet schema")
        mapping = {}
        for row in list(cs.values)[1:]:
            parent, sub, name, meaning, note = map(clean,row)
            key = sub or parent
            if not key: continue
            if key in mapping or not name or not meaning: raise ValueError(f"Invalid code definition {key}")
            mapping[key] = {"name":name,"meaning":meaning,"note":note,"parent":parent}
        if not {"A","SAME","C1","C2","C3","C4","C5","C6","O"} <= mapping.keys():
            raise ValueError("Missing required change definitions; review official schema")
        rows = []
        for lineno, row in enumerate(list(sheets[0].values)[1:],2):
            r = dict(zip(FIELDS,map(clean,row)))
            if not any(r.values()): continue
            if not all(present(r[k]) for k in ("generic_name","group_name")):
                raise ValueError(f"Row {lineno}: missing identity field")
            cc = codes(r["change_code"])
            if not cc or any(c not in mapping for c in cc) or ("SAME" in cc and len(cc)>1):
                raise ValueError(f"Row {lineno}: invalid change code {cc}")
            old, new = r["บัญชีย่อยเดิม"],r["บัญชีย่อยใหม่"]
            if present(old) and old!="เพิ่ม" and not set(codes(old)) <= OLD:
                raise ValueError(f"Row {lineno}: unrecognized old account {old}")
            if present(new) and new not in NEW|{"ตัดออก","ออก"}:
                raise ValueError(f"Row {lineno}: unrecognized new account {new}")
            try: dt.date.fromisoformat(r["ประกาศราชกิจจาฯ"][:10])
            except ValueError: raise ValueError(f"Row {lineno}: invalid gazette date") from None
            rows.append(r)
        if not rows or len({signature(r) for r in rows})!=len(rows):
            raise ValueError("Empty dataset or exact duplicate source rows")
        return rows, mapping
    finally: wb.close()

def transform(rows, previous, mapping):
    # Preserve original IDs on exact matches; reuse identity matches only if unique on both sides.
    # Never assign a previous ID by row position; unresolved matches get a new UUID.
    if len({r["id"] for r in previous})!=len(previous): raise ValueError("Duplicate previous IDs")
    old_exact = defaultdict(list)
    for r in previous: old_exact[signature(r)].append(r)
    assignments = {}
    used = set()
    for i,r in enumerate(rows):
        candidates = old_exact[signature(r)]
        if len(candidates)==1:
            rid=candidates[0]["id"]
            if rid not in used: assignments[i]=rid; used.add(rid)
    old_by = defaultdict(list); new_by = defaultdict(list)
    for r in previous:
        if r["id"] not in used: old_by[signature(r,IDENTITY)].append(r)
    for i,r in enumerate(rows):
        if i not in assignments: new_by[signature(r,IDENTITY)].append(i)
    ambiguous=0
    for k, indices in new_by.items():
        candidates=old_by[k]
        if len(indices)==len(candidates)==1:
            rid=candidates[0]["id"]; assignments[indices[0]]=rid; used.add(rid)
        elif candidates: ambiguous+=len(indices)
    result=[]
    for i,r in enumerate(rows):
        cc=codes(r["change_code"])
        result.append(dict(r,id=assignments.get(i) or "NLEM-"+uuid.uuid4().hex,
            view_type="same" if cc==["SAME"] else "changed",
            change_codes=cc,change_label=", ".join(mapping[c]["name"] for c in cc),
            change_meaning="; ".join(mapping[c]["meaning"] for c in cc),
            search_text=" ".join(v for v in r.values() if present(v))))
    previous_by_id={r["id"]:r for r in previous}
    updated=sum(r["id"] in previous_by_id and signature(r)!=signature(previous_by_id[r["id"]]) for r in result)
    report={"record_count":len(result),"added":len(result)-len(assignments),"removed":len(previous)-len(used),"modified":updated,"unchanged":len(assignments)-updated,"ambiguous_identity_rows":ambiguous,
            "condition_count":sum(present(r["เงื่อนไข"]) for r in result),"warning_count":sum(present(r["คำเตือน/ข้อควรระวัง"]) for r in result),
            "change_counts":dict(sorted(Counter(c for r in result for c in r["change_codes"]).items()))}
    return result,report

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("source",nargs="?",type=Path,default=ROOT/"data"/"source-media.php 2.xlsx")
    p.add_argument("--out-dir",type=Path,default=ROOT/"data")
    p.add_argument("--previous",type=Path,default=ROOT/"data"/"nlem.json")
    p.add_argument("--dataset-version",help="ISO date of dataset release (not app deployment)")
    p.add_argument("--check",action="store_true",help="Validate committed data against Excel, without writing")
    args=p.parse_args()
    rows,mapping=get_source(args.source)
    previous=read_json(args.previous,[])
    result,report=transform(rows,previous,mapping)
    raw=args.source.read_bytes()
    sha=hashlib.sha1(f"blob {len(raw)}\0".encode()+raw).hexdigest()
    old_meta=read_json(args.previous.parent/"meta.json",{})
    date=max(r["ประกาศราชกิจจาฯ"][:10] for r in rows)
    version=args.dataset_version or (old_meta.get("dataset_version") if old_meta.get("source_git_blob")==sha else None) or date
    dt.date.fromisoformat(version)
    meta={"dataset_name":"National List of Essential Medicines Thailand","dataset_version":version,"record_count":len(result),"source_file":args.source.name,"app_version":"2.0.0","source_announcement_date":date,"source_git_blob":sha}
    if args.check:
        if report["added"] or report["removed"] or report["modified"] or report["ambiguous_identity_rows"]:
            raise ValueError(f"Committed data differs from workbook: {report}")
        if [signature(r) for r in previous]!=[signature(r) for r in rows]:
            raise ValueError("Committed row order differs from workbook")
        if old_meta.get("record_count")!=len(rows) or old_meta.get("source_git_blob")!=sha:
            raise ValueError("Metadata differs from workbook")
        if read_json(args.previous.parent/"code-map.json",{})!=mapping:
            raise ValueError("Code map differs from workbook")
        for r, expected in zip(previous,result):
            for k in ("id","view_type","change_codes","change_label","change_meaning","search_text"):
                if r.get(k)!=expected[k]: raise ValueError(f"Derived field mismatch: {r['id']} {k}")
    else:
        args.out_dir.mkdir(parents=True,exist_ok=True)
        for name,obj in (("nlem.json",result),("code-map.json",mapping),("meta.json",meta),("validation-report.json",report)):
            target=args.out_dir/name
            temp=target.with_suffix(".tmp")
            temp.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
            temp.replace(target)
    print(json.dumps(report,ensure_ascii=False,indent=2))
if __name__=="__main__": main()
