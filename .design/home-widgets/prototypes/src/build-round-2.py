# Builds prototypes/round-2-catalogue.html from round-2-catalogue.md and the template.
# python3 build-round-2.py ../../round-2-catalogue.md round-2-catalogue.template.html ../round-2-catalogue.html
import re, json, html, sys
md = open(sys.argv[1]).read()
tpl = open(sys.argv[2]).read()
def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', t)
    t = re.sub(r'`(.+?)`', r'<code>\1</code>', t)
    return t
cat_part = md[md.index('## 1.'):md.index('## 2.')]
jobs, items, job = [], [], None
for line in cat_part.splitlines():
    m = re.match(r'### [A-Z]\. (.+)', line)
    if m: job = m.group(1); jobs.append(job); continue
    if line.startswith('| W'):
        c = [x.strip() for x in line.strip('|').split('|')]
        items.append(dict(id=c[0], name=re.sub(r'\*', '', c[1]), what=inline(c[2]), reads=c[3], sizes=c[4], scope=c[5], native=c[6]=='◆', wave=c[7], job=job))
audit = md[md.index('## 3.'):]
rows = [l for l in audit.splitlines() if l.startswith('| ') and not l.startswith('| Widget') and not l.startswith('| ---')]
shipped = set()
for r in rows:
    m = re.search(r'W\d\d', r.strip('|').split('|')[2])
    if m: shipped.add(m.group(0))
for it in items: it['shipped'] = it['id'] in shipped
trs = ''.join('<tr>' + ''.join(f'<td>{inline(x.strip())}</td>' for x in r.strip('|').split('|')) + '</tr>' for r in rows)
intro = re.search(r'\*\*The finding behind most rows:\*\*(.+)', audit).group(1).strip()
fixes_md = audit[audit.index('**Fixes that apply'):]
fixes = []
for l in fixes_md.splitlines()[1:]:
    if re.match(r'\d+\. ', l): fixes.append([inline(l.split('. ',1)[1]), []])
    elif l.strip().startswith('- ') and fixes: fixes[-1][1].append(inline(l.strip()[2:]))
fx = ''.join(f'<li>{a}' + (f"<ul>{''.join(f'<li>{b}</li>' for b in sub)}</ul>" if sub else '') + '</li>' for a, sub in fixes)
audit_html = f'<p class="lead"><b style="color:var(--fg)">Behind most rows:</b> {inline(intro)}</p><div class="audit"><table><thead><tr><th>Widget today</th><th>What\'s wrong</th><th>What happens</th></tr></thead><tbody>{trs}</tbody></table></div><h3 style="margin:8px 0 0;font-size:14px">Fixed once, for every widget</h3><ol class="fixes">{fx}</ol>'
out = tpl.replace('/*CATALOGUE*/[]', json.dumps(items, ensure_ascii=False)).replace('/*JOBS*/[]', json.dumps(jobs, ensure_ascii=False)).replace('<!--AUDIT-->', audit_html)
out = out.replace('</style>', '.fixes { margin: 0; padding-left: 20px; color: var(--muted); display: grid; gap: 6px; max-width: 80ch; } .fixes b { color: var(--fg); font-weight: 600; } .fixes ul { margin: 4px 0 0; padding-left: 18px; } code { font-size: 12px; color: var(--fg); }\n</style>', 1)
open(sys.argv[3], 'w').write(out)
print(len(items), 'ideas', len(shipped), 'shipped ids', len(jobs), 'jobs', len(rows), 'audit rows', len(fixes), 'fixes')
