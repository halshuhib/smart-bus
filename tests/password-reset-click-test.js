// اختبار ضغط استعادة كلمة المرور بمحاكاة Firebase كاملة؛ لا تُرسل أي رسالة حقيقية.
// التشغيل بعد تثبيت jsdom في /tmp/sbtest: node tests/password-reset-click-test.js
"use strict";
const fs = require("fs");
const path = require("path");
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require("jsdom")); }
catch (e) { ({ JSDOM, VirtualConsole } = require("/tmp/sbtest/node_modules/jsdom")); }
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const tick = ms => new Promise(r => setTimeout(r, ms || 120));
function assert(x, m) { if (!x) throw new Error(m); }

function makeDom(url, calls) {
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => console.log("JSDOMERR", (e.detail && e.detail.stack) || e.message));
  const emptySnap = { docs: [], empty: true, size: 0, forEach() {} };
  const coll = () => {
    const q = {
      where: () => q, orderBy: () => q, limit: () => q,
      get: async () => emptySnap,
      doc: id => ({ id, get: async () => ({ exists: false, data: () => undefined }),
        set: async () => {}, update: async () => {}, onSnapshot: () => () => {} }),
      add: async () => ({ id: "x" }), onSnapshot: () => () => {}
    };
    return q;
  };
  return new JSDOM(html, {
    url, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.scrollTo = () => {};
      w.HTMLElement.prototype.scrollIntoView = function () {};
      w.alert = () => {}; w.confirm = () => true; w.prompt = () => { throw new Error("prompt must not be used"); };
      w.firebase = {
        initializeApp() {},
        auth: () => ({
          languageCode: "",
          onAuthStateChanged: () => {},
          signOut: async () => {},
          sendPasswordResetEmail: async email => { calls.push(["send", email]); },
          verifyPasswordResetCode: async code => { calls.push(["verify", code]); return "user@example.com"; },
          confirmPasswordReset: async (code, pass) => { calls.push(["confirm", code, pass.length]); }
        }),
        firestore: () => ({ collection: coll, batch: () => ({ set() {}, update() {}, commit: async () => {} }) })
      };
    }
  });
}

(async () => {
  // 1) طلب الاستعادة من نافذة الدخول
  const calls = [];
  const dom = makeDom("https://halshuhib.github.io/smart-bus/", calls);
  const w = dom.window, d = w.document;
  await tick(300);
  d.getElementById("authBtn").click(); await tick();
  assert(d.getElementById("modalTitle").textContent === "تسجيل الدخول", "login modal opens");
  const eye = [...d.querySelectorAll("#modalBody button")].find(b => b.textContent === "👁");
  assert(eye, "password eye exists in login");
  const loginPass = d.querySelector('#modalBody input[name="password"]');
  eye.click(); assert(loginPass.type === "text", "eye shows password");
  eye.click(); assert(loginPass.type === "password", "eye hides password");
  d.querySelector('#modalBody input[name="email"]').value = "Owner@Example.com";
  const forgot = [...d.querySelectorAll("#modalBody button")].find(b => b.textContent.includes("نسيت كلمة المرور"));
  assert(forgot, "forgot button exists");
  forgot.click(); await tick();
  assert(d.getElementById("modalTitle").textContent === "استعادة كلمة المرور", "independent reset modal");
  assert(!d.getElementById("modalBody").textContent.includes("ولي أمر جديد"), "no signup tabs in reset modal");
  assert(d.getElementById("modalBody").textContent.includes("البريد غير المرغوب فيه"), "spam warning before send");
  assert(d.getElementById("modalBody").textContent.includes("الإبلاغ عن رسالة مرغوب فيها"), "not-spam step before send");
  assert(d.querySelector('#modalBody input[name="email"]').value === "Owner@Example.com", "email prefilled");
  // بريد خاطئ: رسالة عربية ولا إرسال
  d.querySelector('#modalBody input[name="email"]').value = "bad";
  d.getElementById("resetSendBtn").click(); await tick();
  assert(calls.length === 0, "invalid email not sent");
  assert(d.getElementById("resetMsg").textContent.includes("بريداً إلكترونياً صحيحاً"), "invalid email message");
  // بريد صحيح: إرسال محاكى مرة واحدة ثم إغلاق تلقائي
  d.querySelector('#modalBody input[name="email"]').value = "Owner@Example.com";
  d.getElementById("resetSendBtn").click(); await tick(300);
  assert(JSON.stringify(calls) === JSON.stringify([["send", "owner@example.com"]]), "reset sent once normalized: " + JSON.stringify(calls));
  assert(d.getElementById("resetMsg").textContent.includes("غير المرغوب فيه"), "spam warning after send");
  assert(!d.getElementById("modal").classList.contains("hidden"), "success message visible before close");
  await tick(3600);
  assert(d.getElementById("modal").classList.contains("hidden"), "modal auto-closes after success");

  // 2) رابط الاستعادة: لا استهلاك عند الفتح، عين، وحفظ عند الضغط فقط
  const calls2 = [];
  const dom2 = makeDom("https://halshuhib.github.io/smart-bus/?mode=resetPassword&oobCode=TESTCODE", calls2);
  const d2 = dom2.window.document;
  await tick(300);
  assert(d2.getElementById("modalTitle").textContent === "تعيين كلمة مرور جديدة", "new password modal from link");
  assert(calls2.length === 0, "code not consumed on open");
  assert(!dom2.window.location.search.includes("TESTCODE"), "code stripped from URL");
  const eyes = [...d2.querySelectorAll("#modalBody button")].filter(b => b.textContent === "👁");
  assert(eyes.length === 2, "eye on both new password fields");
  d2.querySelector('#modalBody input[name="password"]').value = "newpass123";
  d2.querySelector('#modalBody input[name="passwordConfirm"]').value = "newpass123";
  eyes[0].click();
  assert(d2.querySelector('#modalBody input[name="password"]').type === "text", "new password eye works");
  d2.getElementById("newPassBtn").click(); await tick(300);
  assert(JSON.stringify(calls2) === JSON.stringify([["verify", "TESTCODE"], ["confirm", "TESTCODE", 10]]),
    "verify+confirm on submit only: " + JSON.stringify(calls2));
  assert(d2.getElementById("newPassMsg").textContent.includes("تم تغيير كلمة المرور"), "changed message");
  console.log("PASSWORD RESET CLICK TEST OK");
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
