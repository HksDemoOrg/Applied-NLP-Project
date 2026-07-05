"""Scratch util: render a Markdown file to a print-styled, self-contained HTML
file (for headless-browser -> PDF). Untracked by design (_-prefixed)."""
import sys
import markdown

src, dst = sys.argv[1], sys.argv[2]
with open(src, encoding="utf-8") as f:
    text = f.read()

# Render GitHub-style checkboxes as real checkboxes
md = markdown.Markdown(extensions=["extra", "sane_lists", "smarty"])
body = md.convert(text)
# Task-list items: "[ ]" / "[x]" at the start of <li> -> checkbox glyphs
body = body.replace("<li>[ ] ", '<li class="task">&#9744; ')
body = body.replace("<li>[x] ", '<li class="task done">&#9745; ')
body = body.replace("<li>[X] ", '<li class="task done">&#9745; ')

CSS = """
@page { size: Letter; margin: 14mm 12mm; }
* { box-sizing: border-box; }
body {
  font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 11.5pt; line-height: 1.5; color: #1a1a1a; max-width: 820px;
  margin: 0 auto; padding: 0 6px;
}
h1 { font-size: 22pt; border-bottom: 3px solid #111; padding-bottom: 6px; margin: 18px 0 10px; }
h2 { font-size: 16pt; border-bottom: 1px solid #ccc; padding-bottom: 4px; margin: 22px 0 8px; page-break-after: avoid; }
h3 { font-size: 13pt; margin: 16px 0 6px; page-break-after: avoid; }
h1, h2, h3 { line-height: 1.25; }
p { margin: 7px 0; }
ul, ol { margin: 6px 0 6px 0; padding-left: 24px; }
li { margin: 3px 0; }
li.task { list-style: none; margin-left: -20px; }
li.task.done { color: #555; }
code {
  font-family: "Cascadia Code", Consolas, "SF Mono", Menlo, monospace;
  font-size: 0.88em; background: #f0f1f3; padding: 1px 5px; border-radius: 4px;
  border: 1px solid #e1e3e7; white-space: nowrap;
}
pre { background: #f6f8fa; border: 1px solid #e1e3e7; border-radius: 6px; padding: 10px 12px; overflow-x: auto; }
pre code { background: none; border: none; padding: 0; white-space: pre; }
blockquote {
  margin: 8px 0; padding: 6px 14px; border-left: 4px solid #6c7a89;
  background: #f7f9fb; color: #2a3744; border-radius: 0 4px 4px 0;
}
blockquote p { margin: 4px 0; }
hr { border: none; border-top: 2px solid #ddd; margin: 22px 0; }
a { color: #0b5fff; text-decoration: none; }
strong { color: #000; }
table { border-collapse: collapse; margin: 10px 0; width: 100%; }
th, td { border: 1px solid #ccc; padding: 5px 9px; text-align: left; font-size: 0.95em; }
th { background: #f0f1f3; }
"""

html = (
    "<!doctype html><html><head><meta charset='utf-8'>"
    "<meta name='viewport' content='width=device-width, initial-scale=1'>"
    f"<style>{CSS}</style></head><body>{body}</body></html>"
)
with open(dst, "w", encoding="utf-8") as f:
    f.write(html)
print(f"wrote {dst} ({len(html)} bytes)")
