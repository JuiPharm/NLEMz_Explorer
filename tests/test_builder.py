import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from build_from_excel import FIELDS, transform

MAPPING={"SAME":{"name":"Same","meaning":"Same"},"C4":{"name":"Change 4","meaning":"Changed condition"}}
def rec(name,condition="",no="1"):
    r=dict.fromkeys(FIELDS,"")
    r.update(generic_name=name,dosage="tab",strength_salt="10 mg",group_name="Group",change_code="SAME",no=no)
    r["เงื่อนไข"]=condition
    return r

class StableIDTests(unittest.TestCase):
    def test_reordered_rows_keep_ids(self):
        a,b=rec("A"),rec("B")
        old=[dict(a,id="NLEM-0001"),dict(b,id="NLEM-0002")]
        new,report=transform([b,a],old,MAPPING)
        self.assertEqual([r["id"] for r in new],["NLEM-0002","NLEM-0001"])
        self.assertEqual(report["unchanged"],2)
    def test_unique_modified_identity_keeps_id(self):
        a=rec("A")
        modified=dict(a,change_code="C4")
        modified["เงื่อนไข"]="new condition"
        new,report=transform([modified],[dict(a,id="NLEM-0001")],MAPPING)
        self.assertEqual(new[0]["id"],"NLEM-0001")
        self.assertEqual(report["modified"],1)
    def test_ambiguous_identity_never_reuses_wrong_id(self):
        old=[dict(rec("A","a","1"),id="NLEM-0001"),dict(rec("A","b","2"),id="NLEM-0002")]
        new,report=transform([rec("A","c","1"),rec("A","d","2")],old,MAPPING)
        self.assertTrue(all(r["id"] not in {"NLEM-0001","NLEM-0002"} for r in new))
        self.assertEqual(report["ambiguous_identity_rows"],2)
    def test_exact_match_among_same_identity(self):
        a,b=rec("A","a","1"),rec("A","b","2")
        new,report=transform([b,a],[dict(a,id="NLEM-0001"),dict(b,id="NLEM-0002")],MAPPING)
        self.assertEqual([r["id"] for r in new],["NLEM-0002","NLEM-0001"])
    def test_removed_id_not_reused_for_new_drug(self):
        new,report=transform([rec("B")],[dict(rec("A"),id="NLEM-0001")],MAPPING)
        self.assertNotEqual(new[0]["id"],"NLEM-0001")
        self.assertEqual((report["added"],report["removed"]),(1,1))
