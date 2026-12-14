"""Generate reviewable V2 combined nodes from one local collection (Python 3.9+).

python3 scripts/resolve_v2_names.py --dataset e-cigs
Output in output/resolution/<dataset>/ contains original aliases, including
contact information. Keep it private. No database, public file or browser edits.
"""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
LEGAL = r"(?:incorporated|inc|llc|corp(?:oration)?|ltd|limited|gmbh|plc|llp|sarl)"
SUFFIX = re.compile(r"(?:\s+" + LEGAL + r")+$", re.I)
ADDRESS = re.compile(r"\s+(?=\d+\s+[^,]+\b(?:st|street|rd|road|ave|avenue|suite|blvd|drive)\b)", re.I)
# Complete names only. Don't equate subsidiaries, departments or email domains.
ALIASES = {s: "JUUL Labs" for s in (
    "juul", "juul lab", "juul labs", "juul laboratories", "juul e cigarette company"
)}
ALIASES.update({"red bull": "Red Bull", "red bull gmb": "Red Bull"})
COMPANY = re.compile(r"\b(?:labs?|laboratories|pharmaceuticals|pharma|therapeutics|technologies|analytical|biotech|biosciences)$", re.I)
GENERIC = re.compile(r"^(?:department|division|faculty|school|section|laboratory|office|unit|center|centre|institute|hospital|university|research group|director|professor)\b", re.I)


def key(text):
    text = unicodedata.normalize("NFKC", text).casefold().replace(".", "")
    return " ".join(re.findall(r"[^\W_]+", text.replace("&", " and ")))


def org_parts(raw, affiliation=False, known=()):
    """Extract whole organization components. Ignore unknown address fragments."""
    clean = re.sub(r"\S+@\S+|https?://\S+", " ", raw)
    clean = re.sub(r"\b(?:electronic address|e-mail|email|correspondence to)\s*:.*", "", clean, flags=re.I)
    for block in clean.split(";"):
        pieces = [s.strip(" .") for s in block.split(",")]
        for i, part in enumerate(pieces):
            part = re.sub(r"^(?:\d{4,}(?=[A-Z])|\d+\s+|[a-z]\s+(?=[A-Z]))", "", part)
            part = ADDRESS.split(part)[0].strip()
            # Also handle "Company Inc. Washington, DC".
            part = re.split(r"(?i)\s+" + LEGAL + r"\.\s+", part, maxsplit=1)[0]
            form = key(part)
            base = SUFFIX.sub("", form)
            if not base or base.isdigit() or re.fullmatch(LEGAL, base):
                continue
            if base in ALIASES:
                yield key(ALIASES[base]), ALIASES[base]
                continue
            legal = base != form or (i+1 < len(pieces) and re.match("^"+LEGAL+r"\b", key(pieces[i+1])))
            if len(pieces)>1 and (GENERIC.match(base) or re.search(r"\b(?:university|college|hospital)\b", base)):
                continue  # campus and department qualifiers can be significant
            if i or affiliation:
                if not (legal or COMPANY.search(base) or
                        (base in known and len(base) >= 5 and i == 0)):
                    continue
            if len(base) < 3 or len(base) > 140 or re.search(r"\b\d{4,}\b", base):
                continue
            name = SUFFIX.sub("", part.replace(".", "")).strip()
            yield base, name


def person_key(raw):
    name = re.split(r"\s*(?:;|\||\(|<|\S+@\S+)", raw)[0].strip()
    name = re.sub(r"^(?:Dr|Prof)\.?\s+", "", name, flags=re.I)
    name = re.sub(r",?\s+(?:Ph\.?D|M\.?D|MPH|MSc)\.?$", "", name, flags=re.I)
    if name.count(",") == 1:
        last, first = name.split(",")
        if key(first) not in {"jr", "sr", "ii", "iii", "iv"}:
            name = first.strip()+" "+last.strip()
    return key(name).replace("’", "").split()


def group(label, name, variants, reason):
    names = sorted(variants)
    digest = hashlib.sha256(json.dumps([label, names]).encode()).hexdigest()[:20]
    prefix = "o:" if label == "Org" else "a:"
    return dict(id="merge:er-name-"+digest, label=label, name=name,
                members=[prefix+n for n in names], memberNames=names,
                provisional=True, reason=reason)


def people_groups(papers, review):
    buckets, pmids, colleagues = defaultdict(set), defaultdict(set), defaultdict(set)
    for paper in papers:
        team = set(paper["authors"])
        for raw in team:
            tokens = person_key(raw)
            if len(tokens) < 2:
                continue
            buckets[tuple(tokens)].add(raw)
            pmids[raw].add(paper["pmid"])
            if len(team) <= 80:
                colleagues[raw].update(team - {raw})
    # Try omitted middle names or initials only against full names supported
    # by shared coauthors. Never join two names listed on the same paper.
    index = defaultdict(list)
    for tokens in buckets:
        if len(tokens[0]) > 1:
            index[tokens[0][0], tokens[-1]].append(tokens)
    links = {}
    for t, names in buckets.items():
        if len(t)>2 and len(t[0])>1:
            continue
        candidates = []
        for u in index[t[0][0], t[-1]]:
            if u == t or (len(t[0])>1 and t[0]!=u[0]):
                continue
            if t[1:-1] and [s[0] for s in t[1:-1]] != [s[0] for s in u[1:-1]]:
                continue
            if any(len(colleagues[a] & colleagues[b]) >= 2 for a in names for b in buckets[u]):
                candidates.append(u)
        if len(candidates)==1:
            links[t] = candidates[0]
        elif candidates:
            review.append(dict(issue="Ambiguous author", names=sorted(names),
                               candidates=sorted(" ".join(u) for u in candidates)))
    merged = defaultdict(set)
    for t, names in buckets.items():
        target = links.get(t,t)
        # No transitive inference through another abbreviated spelling.
        merged[t if target in links else target].update(names)
    for t, names in sorted(merged.items()):
        if len(names)<2:
            continue
        if len(t[0])==1 or sum(len(pmids[n]) for n in names)!=len(set().union(*(pmids[n] for n in names))):
            review.append(dict(issue="Initials only or same-paper collision", names=sorted(names)))
            continue
        display = min(names, key=lambda n: (',' in n, -len(person_key(n)[0]), -len(person_key(n)), n))
        yield group("Author",display,names,"Normalized name. Abbreviated matches require two shared co-authors.")


def org_groups(disclosures, affiliations, registry, review):
    variants, labels, owners = defaultdict(set), defaultdict(set), defaultdict(set)
    def add(raw, address):
        for k, display in org_parts(raw, address, known):
            variants[k].add(raw)
            labels[k].add(display)
            owners[raw].add(k)
    known = set()
    for raw in sorted(disclosures):
        add(raw, False)
    known.update(variants)
    for raw in sorted(affiliations):
        add(raw, True)
    for raw, keys in owners.items():
        if len(keys)>1:
            review.append(dict(issue="Multiple organizations", raw=raw, groups=sorted(keys)))
    for k, names in sorted(variants.items()):
        ids = {rid for n in names for rid in registry.get(n, ())}
        if len(ids)>1:
            review.append(dict(issue="Conflicting registry IDs", key=k, ids=sorted(ids), names=sorted(names)))
            # Only explicit whole-name aliases may cross registry IDs.
            if k not in ALIASES:
                continue
        display = min(labels[k], key=lambda s:(len(s),s))
        if len(names)>1 or display not in names:
            reason = "Organization name without address, email or legal suffix."
            if len(ids)>1:
                reason += " Review conflicting registry IDs: " + ", ".join(sorted(ids))
            yield group("Org",display,names,reason)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset",default="e-cigs")
    parser.add_argument("--source",type=Path,default=ROOT/"public")
    parser.add_argument("--output",type=Path,default=ROOT/"output"/"resolution")
    args = parser.parse_args()
    slug = args.dataset
    if not re.fullmatch("[a-z0-9]+(?:-[a-z0-9]+)*",slug):
        parser.error("Invalid collection slug")
    suffix = "" if slug=="e-cigs" else "-"+slug
    def read(name):
        return json.loads((args.source/(name+".json")).read_text(encoding="utf8"))
    papers = read("v2-"+slug)
    aff = read("v2-affiliations"+suffix)
    affiliations = set(aff["organizations"]) if "organizations" in aff else {
        n for entries in aff.values() for _,n in entries if n}
    orgs = {n for p in papers for n in p["orgs"] if n}
    for _, names, funding, _ in read("institutions-"+slug):
        if funding:
            orgs.update(names)
    types = read("v2-types"+suffix)
    registry = defaultdict(set)
    rows = ((raw,*types["registry"][idx]) for raw,idx in types["rows"]) if isinstance(types,dict) else types
    for raw, _, rid, *_ in rows:
        if rid:
            registry[raw].add(rid)
    review = []
    groups = list(org_groups(orgs, affiliations, registry, review))
    print("Organization groups:",len(groups))
    groups.extend(people_groups(papers, review))
    out = args.output/slug
    out.mkdir(parents=True,exist_ok=True)
    for file, data in [("groups",groups),("review",review)]:
        (out/(file+".json")).write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
    print(f"{len(papers)} papers, {len(groups)} provisional groups, {len(review)} review flags in {out}")


if __name__ == "__main__":
    main()
