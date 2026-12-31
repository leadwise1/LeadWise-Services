"""Local browser regression with real Firebase emulator account; no external network."""
import os, re, subprocess, json, time, urllib.request, urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

assert os.environ.get("INTEL_V2_EXPECTED_PROJECT_ID") == "demo-intel"
assert os.environ.get("FIRESTORE_EMULATOR_HOST") == "127.0.0.1:8080"
assert os.environ.get("FIREBASE_AUTH_EMULATOR_HOST") == "127.0.0.1:9099"
assert os.environ.get("LEARNER_NOTIFICATIONS_ENABLED") == "false"
out=Path(os.environ.get("INTEL_BROWSER_OUTPUT_DIR","/tmp/leadwise-intel-browser"))
out.mkdir(parents=True,exist_ok=True)
base="http://127.0.0.1:3100/admin/intel"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("INTEL_CHROMIUM_PATH"),headless=True,args=["--no-sandbox"])
    ctx=browser.new_context(viewport={"width":1440,"height":1050},device_scale_factor=1)
    external=[]
    def gate(route):
        if re.match(r"^https?://(?:127\.0\.0\.1|localhost)(?::\d+)?(?:/|$)",route.request.url):
            route.continue_()
        else:
            external.append(route.request.url.split('/')[2] if '://' in route.request.url else 'non-http')
            route.abort()
    ctx.route("**/*",gate)
    page=ctx.new_page()
    page.on("pageerror",lambda e: print("Browser JS error:",str(e).splitlines()[0]))
    page.goto(base,wait_until="networkidle")
    expect(page.get_by_role("heading",name="Administrator access")).to_be_visible()
    # The headless browser cannot open the emulator Google popup. Obtain a
    # genuine synthetic Google-provider token from the actual Auth emulator,
    # then initialize Firebase's browser persistence before loading the UI.
    # The app itself still reads and validates the token through its real SDK/API.
    # No production auth code or credentials are involved.
    synthetic_auth_url="http://127.0.0.1:3100/__intel_test_auth"
    page.route(synthetic_auth_url,lambda route: route.fulfill(status=200,content_type="text/html",body="<html><body>Emulator sign-in fixture</body></html>"))
    page.goto(synthetic_auth_url)
    email="owner@synthetic.invalid"
    post_body=urllib.parse.urlencode({"providerId":"google.com","id_token":json.dumps({"sub":"synthetic-"+email,"email":email,"email_verified":True,"name":"Synthetic Owner"})})
    request=urllib.request.Request("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-only",data=json.dumps({"requestUri":"http://localhost","postBody":post_body,"returnSecureToken":True,"returnIdpCredential":True}).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(request,timeout=10) as response:
        token=json.load(response)
    assert token["email"]==email
    stored={"uid":token["localId"],"email":email,"emailVerified":True,"displayName":"Synthetic Owner","isAnonymous":False,"providerData":[{"providerId":"google.com","uid":"synthetic-"+email,"email":email,"displayName":"Synthetic Owner","phoneNumber":None,"photoURL":None}],"stsTokenManager":{"refreshToken":token["refreshToken"],"accessToken":token["idToken"],"expirationTime":int(time.time()*1000)+int(token["expiresIn"])*1000},"createdAt":str(int(time.time()*1000)),"lastLoginAt":str(int(time.time()*1000)),"apiKey":"demo-only","appName":"[DEFAULT]"}
    page.evaluate("(value) => localStorage.setItem('firebase:authUser:demo-only:[DEFAULT]', JSON.stringify(value))",stored)
    page.goto(base,wait_until="networkidle")
    expect(page.get_by_role("heading",name="Beneficiary Demographic & Equity Audit")).to_be_visible(timeout=20000)
    expect(page.locator(".intel-table tbody tr")).to_have_count(3,timeout=20000)
    page.screenshot(path=str(out/"LeadWise-Intel-v2-report.png"),full_page=True)
    # Confirm the report is allowlisted in DOM, and the visible download is PDF-safe.
    report_text=page.locator(".intel-report").inner_text()
    for secret in ("synthetic.invalid","PRIVATE_TEST","SYNTHETIC_SOURCE_LINK","synthetic-attempt-1"):
        assert secret not in report_text
    page.emulate_media(media="print")
    assert page.evaluate("getComputedStyle(document.body).backgroundColor") == "rgb(255, 255, 255)"
    page.pdf(path=str(out/"LeadWise-Intel-v2-synthetic-report.pdf"),prefer_css_page_size=True,print_background=True)
    page.emulate_media(media="screen")
    pdf_text=subprocess.check_output(["pdftotext",str(out/"LeadWise-Intel-v2-synthetic-report.pdf"),"-"],text=True)
    assert "Beneficiary Demographic" in pdf_text and "enrollment id" in pdf_text.lower() and "Synthetic preview" in pdf_text
    for secret in ("synthetic.invalid","PRIVATE_TEST","SYNTHETIC_SOURCE_LINK","synthetic-attempt-1","Private impact ledger","Refresh receipt"):
        assert secret not in pdf_text
    page.get_by_label("Enrollment request month").fill("2025-11")
    expect(page.locator(".intel-table tbody tr")).to_have_count(1)
    page.get_by_role("button",name="Clear filters").click()
    expect(page.locator(".intel-table tbody tr")).to_have_count(3)
    page.get_by_label("Baseline income").select_option("25-50k")
    expect(page.locator(".intel-table tbody tr")).to_have_count(1)
    page.screenshot(path=str(out/"LeadWise-Intel-v2-filtered-report.png"),full_page=True)
    page.get_by_role("button",name="Clear filters").click()
    expect(page.locator(".intel-table tbody tr")).to_have_count(3)
    page.get_by_role("button",name="Private impact ledger").click()
    page.get_by_label("Find learner by exact verified email").fill("learner@synthetic.invalid")
    page.get_by_role("button",name="Find learner",exact=True).click()
    expect(page.get_by_text("Synthetic Learner · learner@synthetic.invalid",exact=True)).to_be_visible(timeout=20000)
    expect(page.locator(".intel-enrollment")).to_have_count(3)
    # Choose Cybersecurity (existing verified impact notes), then the linked Academy Data Analytics attempt.
    page.locator(".intel-enrollment").filter(has_text="Google Cybersecurity").click()
    expect(page.get_by_text("PRIVATE_TEST_OUTCOME narrative",exact=True)).to_be_visible()
    page.screenshot(path=str(out/"LeadWise-Intel-v2-impact-history.png"),full_page=True)
    page.get_by_label("Outcome date",exact=True).fill("2025-11-23")
    page.get_by_label("Private narrative").fill("SYNTHETIC_BROWSER_FOLLOWUP")
    page.get_by_role("button",name="Save note",exact=True).click()
    expect(page.get_by_text("SYNTHETIC_BROWSER_FOLLOWUP",exact=True)).to_be_visible(timeout=20000)
    page.locator(".intel-enrollment").filter(has_text="Google Data Analytics").filter(has_text="Confirmed").click()
    expect(page.get_by_text("Attempt linked",exact=True)).to_be_visible(timeout=20000)
    page.get_by_role("button",name="Refresh receipt").click()
    expect(page.get_by_text("Already recorded; no duplicate changes.",exact=True)).to_be_visible(timeout=20000)
    expect(page.get_by_text("Loading…",exact=True)).not_to_be_visible()
    expect(page.get_by_role("button",name="Refresh receipt")).to_be_enabled()
    page.screenshot(path=str(out/"LeadWise-Intel-v2-academy-evidence.png"),full_page=True)
    # Printing private mode must not expose case history.
    page.emulate_media(media="print")
    assert not page.locator(".intel-private").is_visible()
    page.emulate_media(media="screen")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(out/"LeadWise-Intel-v2-mobile.png"),full_page=True)
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth+1")
    page.get_by_role("button",name="Sign out").click()
    expect(page.get_by_role("heading",name="Administrator access")).to_be_visible()
    assert "SYNTHETIC_BROWSER_FOLLOWUP" not in page.locator("body").inner_text()
    browser.close()
    print("PASS: real Auth-emulator token consumed by browser SDK (not popup), report/filter/PDF privacy, verified identity lookup, impact note save, Academy receipt replay, private print exclusion, mobile layout, sign-out.")
    print("External requests blocked:",len(external),"(no external request allowed)")
