import unittest
from resolve_v2_names import org_groups, people_groups


class ResolutionTests(unittest.TestCase):
    def test_address_variants_and_email(self):
        raw = "Enthalpy Analytical, Durham, NC. Electronic address: contact@juul.example"
        groups = list(org_groups({"JUUL", "JUUL Labs, Inc.", "JUUL Labs UK Holdco Ltd"},
                                 {raw, "Science, Juul Labs Inc, Washington, DC", "Juul Laboratories, Inc., USA"}, {}, []))
        by_name = {g["name"]: g["memberNames"] for g in groups}
        self.assertEqual(len(by_name["JUUL Labs"]), 4)
        self.assertEqual(by_name["Enthalpy Analytical"], [raw])
        self.assertIn("JUUL Labs UK Holdco", by_name)

    def test_registry_review(self):
        flags = []
        rows = {"JUUL": {"1"}, "JUUL Labs": {"2"}, "Example Inc": {"3"}, "Example": {"4"}}
        groups = list(org_groups(set(rows), set(), rows, flags))
        self.assertEqual([g["name"] for g in groups], ["JUUL Labs"])
        self.assertEqual(len(flags), 2)

    def test_multi_org(self):
        flags = []
        groups = list(org_groups(set(), {"Acme Inc, Boston; Example LLC, Los Angeles"}, {}, flags))
        self.assertEqual(len(groups), 2)
        self.assertEqual(flags[0]["issue"], "Multiple organizations")

    def test_person_evidence(self):
        team = ["Jane Lee", "Sam Wu"]
        rows = [{"pmid":i,"authors":[name]+team} for i,name in enumerate(
            ["J C Verster", "Joris C Verster", "Verster, Joris C"])]
        self.assertEqual(len(list(people_groups(rows, []))[0]["members"]),3)
        rows.append({"pmid":4,"authors":["James C Verster"]+team})
        flags = []
        groups = list(people_groups(rows, flags))
        self.assertTrue(flags)
        self.assertNotIn("J C Verster", groups[0]["memberNames"])

    def test_same_paper(self):
        self.assertFalse(list(people_groups([{"pmid":1,"authors":["John A Doe","John A. Doe"]}], [])))


if __name__ == "__main__":
    unittest.main()
