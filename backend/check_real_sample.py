import sys, os, asyncio
os.chdir(os.path.dirname(os.path.abspath(__file__)))

from database import init_db
init_db()

from parser import split_enquiries
from extractor import StubExtractor
from scorer import compute_priority

with open('../sample-enquiries.txt', 'r', encoding='utf-8') as f:
    raw = f.read()

blocks = split_enquiries(raw)
print(f'Parser: {len(blocks)} blocks found (expected 20)\n')

ext = StubExtractor()

async def run():
    results = []
    for i, block in enumerate(blocks):
        r = await ext.extract(block)
        p = compute_priority(r)
        results.append((i+1, r, p))
    return results

results = asyncio.run(run())

print(f"{'#':<3} {'Genuine':<22} {'Service':<12} {'Priority':<8} {'Name':<22} {'Budget':<25} {'Timeline'}")
print('-' * 115)
for i, r, p in results:
    genuine_str = 'YES' if r.is_genuine else f'NO ({r.anomaly_note})'
    print(f"{i:<3} {genuine_str:<22} {r.service_line:<12} {p:<8} {(r.contact_name or '-'):<22} {(r.budget or '-'):<25} {(r.timeline or '-')}")

print()
non_genuine = [(i, r) for i, r, p in results if not r.is_genuine]
print(f'Not genuine: {len(non_genuine)} entries')
for i, r in non_genuine:
    print(f'  #{i}: {r.summary}')

print()
print('Priority breakdown:')
for pri in ('high', 'medium', 'low'):
    count = sum(1 for _, _, p in results if p == pri)
    print(f'  {pri}: {count}')
