"""Uses the page in a real Chrome the way a visitor would, and then the way things go wrong.

    node tools/build.mjs --home http://localhost:8080 --larkhill http://127.0.0.1:8081 --sorrel http://127.0.0.1:8082
    node tools/serve.mjs &
    python3 tests/browser/page.py [folder for pictures]     # needs: pip install playwright
"""
import json, re, sys
from playwright.sync_api import sync_playwright

shots = sys.argv[1] if len(sys.argv) > 1 else None
HOME = "http://localhost:8080/"
done = []
def ok(name, condition, detail=""):
    assert condition, f"{name}: {detail}"
    done.append(name)

def cm(text, pattern): return float(re.search(pattern, text).group(1))
def wheelchair(case):
    """Yes up to 1 cm lip, 80 cm door, 8.3% ramp, 58 cm bed, 2 cm shower edge."""
    c = case.lower()
    if "lip" in c or "step" in c: return cm(c, r"([\d.]+) cm") <= 1
    if "door" in c: return cm(c, r"([\d.]+) cm") >= 80
    if "ramp" in c: return "%" in c or cm(c, r"1 in ([\d.]+)") >= 12
    if "bed" in c and "high" in c: return cm(c, r"([\d.]+) cm") <= 58
    return "2 cm" in c

def answer_all(pg):
    n = 0
    while pg.locator("#question .case").count():
        case = pg.inner_text("#question .case")
        pg.locator("#question .answers").first.get_by_role("button", name="Yes" if wheelchair(case) else "No", exact=True).click()
        n += 1; assert n < 30
    return n

def agree(pg, name):
    pg.wait_for_selector("#consent[open]"); text = pg.inner_text("#consent"); pg.locator("#consent").get_by_role("button", name=name, exact=True).click(); return text

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def fresh(**kw):
        ctx = b.new_context(viewport={"width": 1280, "height": 900}, **kw); pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.goto(HOME); pg.wait_for_selector("#question .case"); return ctx, pg, errs
    snap = lambda pg, name, sel=None: shots and (pg.locator(sel).first.screenshot(path=f"{shots}/{name}.png") if sel else pg.screenshot(path=f"{shots}/{name}.png"))

    ctx, pg, errs = fresh()
    n = answer_all(pg); ok("eight answers are enough", n == 8, n)
    ok("the result is unchanged", "2 of 4 use the word for something you would refuse." in pg.inner_text("#question"))
    ok("all limits are asked together", "all in one room?" in pg.inner_text("#question .combined"))
    snap(pg, "1-together-question", "#question")

    pg.locator("#site-list .site-box").first.get_by_role("button", name="Ask Larkhill House").click()
    ok("consent names the 29 cases", "29 made-up cases" in agree(pg, "Ask them"))
    pg.wait_for_selector("#site-list .facts"); box = pg.inner_text("#site-list .site-box")
    ok("the rule is shown in numbers", "Its rule in numbers: step or lip at the door: 12 cm at most" in box, box[:600])
    ok("garden fits part by part", "not yet to all of them together" in box)
    ok("orchard is on the line", "On the line" in box and "your limit is 1 cm" in box)
    pg.get_by_role("button", name="Run a surprise check").click()
    ok("the surprise check asks first", "has just drawn 60 new cases" in agree(pg, "Run it"))
    pg.wait_for_function("()=>/surprise check\\. /.test(document.querySelector('#site-list .surprise')?.textContent)")
    ok("honest code passes", "It passed the surprise check." in pg.inner_text(".surprise"), pg.inner_text(".surprise"))
    snap(pg, "2-hotel", "#site-list .site-box")

    # The hotel accepts harder cases than any rulebook, so a few more questions matter now.
    answer_all(pg)
    # Not all limits at once: the page finds the smallest set that fails.
    pg.locator(".combined").get_by_role("button", name="Not together").click(); asked = 0
    while pg.locator(".combined .answers").count():
        text = pg.inner_text(".combined p:last-of-type").lower()
        pg.locator(".combined").get_by_role("button", name="Not together" if "ramp" in text and "bed" in text else "Yes, together").click(); asked += 1; assert asked < 12
    clash = pg.inner_text(".combined")
    ok("the smallest refused set is found", "Not these together" in clash and "ramp" in clash and "bed" in clash and "door" not in clash, clash)
    print("follow-up questions:", asked); snap(pg, "3-not-together", "#question")
    ok("the message names it", "Not all of these at once" in pg.inner_text("#note pre"))

    # Hold, reload, change your mind.
    garden = pg.locator(".facts tbody tr", has_text="Garden Room")
    with ctx.expect_page() as pop: garden.get_by_role("button", name="Hold it on my meaning").click()
    w = pop.value; w.wait_for_selector(".hold button"); w.wait_for_timeout(600); w.get_by_role("button", name="Hold it on this meaning").click()
    pg.wait_for_selector(".held"); ok("held, with the same terms", "is held on your meaning" in pg.inner_text(".held") and "other terms" not in pg.inner_text(".held"))
    pg.reload(); pg.wait_for_selector(".held"); ok("the hold survives a reload", "Garden Room" in pg.inner_text(".held"))
    other = ctx.new_page(); other.goto(HOME); other.wait_for_selector("#question")
    other.evaluate("""async()=>{const {App}=await import('./js/app.js'); await App.ready; App.page.setLimit('door','90')}""")
    pg.wait_for_function("()=>document.querySelector('.held')?.textContent.includes('You have changed your mind')")
    held = pg.inner_text(".held"); ok("another tab's change arrives, and the hold says so", "the hold says 80 cm at least, and you now say 90 cm at least" in held and "no longer fits" in held, held)
    snap(pg, "4-held", ".held"); other.close()

    # A friend's link.
    pg.goto("about:blank"); pg.goto(HOME + "#accessible:bed=53!y;bed=58!n;lip=1!y;door=85!y"); pg.wait_for_selector("text=This link brings somebody's answers."); snap(pg, "5-link", "#question")
    before = pg.evaluate("localStorage.getItem('ff:accessible')")
    pg.get_by_role("button", name="Combine with mine").click()
    you = pg.inner_text("#senses .you").lower(); ok("combined: the stricter line in each part", "door: 90 cm yes" in you and "height of the bed: 53 cm yes, 58 cm no" in you, you)
    pg.get_by_role("button", name="Put my own back").first.click(); ok("my own answers come back", sorted(map(str, json.loads(pg.evaluate("localStorage.getItem('ff:accessible')")))) == sorted(map(str, json.loads(before))))
    ok("no script errors", not errs, errs); ctx.close()

    # Broken links and stored rubbish.
    for hash_ in ["#%E0%A4%A", "#accessible:door=3!y", "#accessible:" + "x" * 5000, "#constructor:y", "#gluten-free"]:
        ctx, pg, errs = fresh(); pg.goto("about:blank"); pg.goto(HOME + hash_); pg.wait_for_selector("#question .case"); ok(f"opens with {hash_[:22]}", not errs, errs); ctx.close()
    ctx, pg, errs = fresh(); pg.evaluate("localStorage.setItem('ff:accessible', JSON.stringify([['lip=1','yes'],['window=2','yes'],null,['door=80','yes']])); localStorage.setItem('ff:held:larkhill-house:accessible','{\"offer\":{}}')")
    pg.reload(); pg.wait_for_selector("#question"); you = pg.inner_text("#senses .you"); ok("one bad entry does not lose the others", "1 cm" in you and "80 cm" in you and not errs, you + str(errs)); ctx.close()

    # Café: the broken promise, and the label its own rule refuses.
    ctx, pg, errs = fresh(); pg.get_by_role("button", name="gluten-free", exact=True).click()
    while pg.locator("#question .case").count(): pg.locator("#question .answers").first.get_by_role("button", name="No", exact=True).click()
    pg.locator("#site-list").get_by_role("button", name="Ask Café Sorrel").click(); agree(pg, "Ask them"); pg.wait_for_selector("#site-list .facts"); cafe = pg.inner_text("#site-list")
    ok("the broken promise is found", "Its code breaks its promise." in cafe and "3 of 12 test cases" in cafe, cafe[:500]); ok("the label its own rule refuses", "They label it gluten-free. Their own rule says no." in cafe, cafe)
    pg.get_by_role("button", name="Run a surprise check").click(); agree(pg, "Run it"); pg.wait_for_function("()=>/surprise check\\. /.test(document.querySelector('#site-list .surprise')?.textContent)")
    ok("the surprise check fails it", "It failed the surprise check." in pg.inner_text(".surprise")); print(pg.inner_text(".surprise").split("\n")[0]); snap(pg, "6-cafe", "#site-list")
    pg.get_by_role("button", name="vegetarian", exact=True).click(); ok("results stay with their word", "surprise" not in pg.inner_text("#site-list"))

    # The page tests itself.
    pg.get_by_role("button", name="Test this page now").click(); pg.wait_for_function("()=>document.querySelector('#self-check').textContent.includes('noticed')"); out = pg.inner_text("#self-check")
    ok("the self-test passes and can fail", "none wrong" in out and "noticed 8:" in out and "missed" not in out, out); print(out.split("\n")[0]); snap(pg, "7-self-test", "#self-check"); ok("no script errors at the café", not errs, errs); ctx.close()

    # Faults: the other site is gone, answers rubbish, or cheats.
    real = None
    def site(name, route=None):
        ctx, pg, errs = fresh(); answer_all(pg)
        if route: ctx.route("http://127.0.0.1:8081/**", route)
        pg.locator("#site-list").get_by_role("button", name="Ask Larkhill House").click(); agree(pg, "Ask them"); return ctx, pg, errs
    ctx, pg, errs = site("gone", lambda r: r.abort()); pg.wait_for_selector("[role=alert]"); ok("a site that is gone is reported", "No answer" in pg.inner_text("[role=alert]") and not errs); ok("and can be asked again", pg.locator("#site-list").get_by_role("button", name="Ask Larkhill House").is_enabled()); ctx.close()
    ctx, pg, errs = site("html", lambda r: r.fulfill(status=200, body="<h1>Hello</h1>", content_type="text/html", headers={"access-control-allow-origin": "*"})); pg.wait_for_selector("[role=alert]"); ok("a site that answers with a web page is reported", not errs); ctx.close()
    def patched(find, put, path):
        def go(r):
            if path in r.request.url:
                body = r.fetch().text(); assert find in body, (path, find); return r.fulfill(status=200, body=body.replace(find, put), headers={"access-control-allow-origin": "*", "content-type": "text/javascript" if path.endswith("js") else "application/json"})
            return r.continue_()
        return go
    ctx, pg, errs = site("nobed", patched("bed: 56, ", "", "house-rules.js")); pg.wait_for_selector("#site-list .facts"); row = pg.inner_text(".facts tbody tr:first-child"); ok("a bed height that is left out is never a yes", "Ask first" in row and "height of the bed" in row, row); ctx.close()
    ctx, pg, errs = site("metres", patched("lip: 0, door: 82, ramp: 5, bed: 56", "lip: 0.05, door: 0.82, ramp: 5, bed: 56", "house-rules.js")); pg.wait_for_selector("#site-list .facts"); row = pg.inner_text(".facts tbody tr:first-child"); ok("metres instead of centimetres are noticed", "Cannot be right" in row and "0.82" in row and "Ask first" in row, row); ctx.close()
    # A cheat: it does what it promised for the levels everybody asks about, and not in between.
    ctx, pg, errs = site("cheat", patched("if (room.lip > 12", "if (!Number.isInteger(room.door) || room.door % 5 || (room.lip > 1 && room.ramp > 5 && room.door < 90)) return 'no'; if (room.lip > 12", "house-rules.js")); pg.wait_for_selector("#site-list .facts"); ok("the fixed test does not see the cheat", "the same verdict as its published rule on all 29 test cases" in pg.inner_text("#site-list"), pg.inner_text("#site-list")[:700])
    pg.get_by_role("button", name="Run a surprise check").click(); agree(pg, "Run it"); pg.wait_for_function("()=>/surprise check\\. /.test(document.querySelector('#site-list .surprise')?.textContent)"); ok("the surprise check does", "It failed the surprise check." in pg.inner_text(".surprise"), pg.inner_text(".surprise")); print(pg.inner_text(".surprise").split("\n")[0]); snap(pg, "8-cheat", ".surprise"); ctx.close()

    # A phone.
    ctx, pg, errs = fresh(); pg.set_viewport_size({"width": 390, "height": 844}); answer_all(pg); pg.locator("#site-list").get_by_role("button", name="Ask Larkhill House").click(); agree(pg, "Ask them"); pg.wait_for_selector("#site-list .facts")
    wide = pg.evaluate("document.documentElement.scrollWidth - innerWidth"); ok("nothing sticks out on a phone", wide <= 0, wide); snap(pg, "9-phone", "#question"); snap(pg, "10-phone-hotel", "#site-list .site-box"); ctx.close(); b.close()
print(f"PASS: {len(done)} checks")
