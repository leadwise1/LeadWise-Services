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
    # Create a fresh synthetic enrollment using the genuine learner API.
    def post(url, data, bearer=None):
        headers={"Content-Type":"application/json"}
        if bearer: headers["Authorization"]="Bearer "+bearer
        req=urllib.request.Request(url,data=json.dumps(data).encode(),headers=headers)
        with urllib.request.urlopen(req,timeout=20) as response: return json.load(response)
    def learner(email):
        payload=urllib.parse.urlencode({"providerId":"google.com","id_token":json.dumps({"sub":"synthetic-"+email,"email":email,"email_verified":True,"name":"Synthetic Learner"})})
        auth=post("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-only",{"requestUri":"http://localhost","postBody":payload,"returnSecureToken":True})
        post("http://127.0.0.1:3100/api/learner",{"joinCommunity":True},auth["idToken"])
        post("http://127.0.0.1:3100/api/learner",{"firstName":"Synthetic","lastName":"Learner","email":email,"zipCode":"00501","householdIncome":"0-25k","employmentStatus":"Unemployed","courseId":"google-cybersecurity-cert","courseTitle":"Synthetic","consent":True},auth["idToken"])
    learner("browser-invite@synthetic.invalid")
    learner("conflict-browser@synthetic.invalid")
    page.get_by_role("button",name="Private impact ledger").click()
    def find(email):
        page.get_by_label("Find learner by exact verified email").fill(email)
        page.get_by_role("button",name="Find learner",exact=True).click()
        expect(page.get_by_text("Synthetic Learner · "+email,exact=True)).to_be_visible(timeout=20000)
        page.locator(".intel-enrollment").filter(has_text="Google Cybersecurity").click()
        expect(page.get_by_role("heading",name="Coursera invitation")).to_be_visible()
        expect(page.get_by_role("button",name="Approve & Invite")).to_be_disabled(timeout=20000)
    find("browser-invite@synthetic.invalid")
    page.get_by_label("I verified this learner’s program request and approve the synthetic invitation.").check()
    page.screenshot(path=str(out/"LeadWise-Intel-Invitation-Approval.png"),full_page=True)
    page.get_by_role("button",name="Approve & Invite").click()
    expect(page.get_by_text("Invitation created — delivery not verified",exact=True)).to_be_visible(timeout=20000)
    expect(page.get_by_role("button",name="Approve & Invite")).not_to_be_visible()
    page.screenshot(path=str(out/"LeadWise-Intel-Invitation-Receipt.png"),full_page=True)
    find("conflict-browser@synthetic.invalid")
    page.get_by_label("I verified this learner’s program request and approve the synthetic invitation.").check()
    page.get_by_role("button",name="Approve & Invite").click()
    expect(page.get_by_text("Review required — do not resend",exact=True)).to_be_visible(timeout=20000)
    page.get_by_text("Provide access manually",exact=True).click()
    page.get_by_label("I checked for an existing invitation and verified manual access.").check()
    panel=page.locator("section.intel-panel").filter(has=page.get_by_role("heading",name="Coursera invitation"))
    panel.get_by_label("Private evidence reference").fill("SYNTHETIC_BROWSER_MANUAL")
    panel.get_by_role("button",name="Record manual access").click()
    expect(page.get_by_text("Manual access recorded",exact=True)).to_be_visible(timeout=20000)
    page.screenshot(path=str(out/"LeadWise-Intel-Invitation-Manual-Fallback.png"),full_page=True)
    page.emulate_media(media="print")
    assert not page.locator(".intel-private").is_visible()
    page.emulate_media(media="screen")
    page.get_by_role("button",name="LMI report").click()
    expect(page.locator(".intel-report")).to_be_visible()
    report_text=page.locator(".intel-report").inner_text()
    assert "SYNTHETIC_BROWSER_MANUAL" not in report_text and "synthetic.invalid" not in report_text
    page.emulate_media(media="print")
    page.pdf(path=str(out/"LeadWise-Intel-Invitation-Privacy-Report.pdf"),prefer_css_page_size=True,print_background=True)
    pdf_text=subprocess.check_output(["pdftotext",str(out/"LeadWise-Intel-Invitation-Privacy-Report.pdf"),"-"],text=True)
    assert "SYNTHETIC_BROWSER_MANUAL" not in pdf_text and "synthetic.invalid" not in pdf_text and "Approve & Invite" not in pdf_text
    browser.close()
    print("PASS invitation browser: explicit approval, created-only receipt, manual fallback, private print and PDF privacy. External requests blocked:",len(external))
