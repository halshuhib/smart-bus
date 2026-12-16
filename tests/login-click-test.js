// اختبار ضغط تسجيل الدخول بمحاكاة Firebase؛ لا حسابات حقيقية ولا كلمات حقيقية.
// التشغيل بعد تثبيت jsdom في /tmp/sbtest: node tests/login-click-test.js
"use strict";
const fs = require("fs");
const path = require("path");
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require("jsdom")); }
catch (e) { ({ JSDOM, VirtualConsole } = require("/tmp/sbtest/node_modules/jsdom")); }
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const tick = ms => new Promise(r => setTimeout(r, ms || 120));
function assert(x, m) { if (!x) throw new Error(m); }

function makeDom(behavior, calls) {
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
    url: "https://halshuhib.github.io/smart-bus/", runScripts: "dangerously",
    pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.scrollTo = () => {};
      w.HTMLElement.prototype.scrollIntoView = function () {};
      w.alert = () => {}; w.confirm = () => true;
      w.firebase = {
        initializeApp() {},
        auth: () => ({
          languageCode: "",
          onAuthStateChanged: () => {},
          signOut: async () => {},
          signInWithEmailAndPassword: async (email, pass) => {
            calls.push([email, pass.length]);
            if (behavior === "ok") return { user: { uid: "u1", email, displayName: "اختبار" } };
            const err = new Error(behavior); err.code = behavior; throw err;
          }
        }),
        firestore: () => ({ collection: coll, batch: () => ({ set() {}, update() {}, commit: async () => {} }) })
      };
    }
  });
}

async function attempt(behavior, email, pass) {
  const calls = [];
  const dom = makeDom(behavior, calls);
  const w = dom.window, d = w.document;
  await tick(200);
  w.showLogin();
  const form = d.querySelector('#modalBody form');
  form.querySelector('input[name="email"]').value = email;
  form.querySelector('input[name="password"]').value = pass;
  form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await tick(250);
  const msg = (d.getElementById("loginMsg") || {}).textContent || "";
  const passAfter = form.querySelector('input[name="password"]').value;
  const btn = d.getElementById("loginBtn");
  dom.window.close();
  return { calls, msg, passAfter, btnText: btn ? btn.textContent : "", btnDisabled: btn ? btn.disabled : null };
}

(async () => {
  // 1) حظر المحاولات المتكررة: رسالة تقول انتظر، لا «كلمة خاطئة»
  let r = await attempt("auth/too-many-requests", "  Owner@Example.com ", "Whatever123");
  assert(r.calls.length === 1 && r.calls[0][0] === "owner@example.com", "email trimmed+lowercased");
  assert(r.msg.includes("توقفت محاولات الدخول مؤقتاً") && r.msg.includes("انتظر"), "too-many message: " + r.msg);
  assert(!r.msg.includes("غير مطابقة"), "too-many must not blame password");
  assert(r.btnText === "دخول" && r.btnDisabled === false, "button restored");

  // 2) بيانات غير مطابقة: تنبيه التعبئة التلقائية القديمة ومسح الحقل
  r = await attempt("auth/invalid-credential", "owner@example.com", "OldPass123");
  assert(r.msg.includes("تعبئة") || r.msg.includes("يعبّئ"), "autofill warning: " + r.msg);
  assert(r.passAfter === "", "password field cleared after invalid-credential");

  // 3) شبكة
  r = await attempt("auth/network-request-failed", "owner@example.com", "Whatever123");
  assert(r.msg.includes("الشبكة"), "network message: " + r.msg);

  // 4) بريد خاطئ الصيغة: لا يُرسل أصلاً
  r = await attempt("ok", "not-an-email", "Whatever123");
  assert(r.calls.length === 0 && r.msg.includes("صحيحاً"), "invalid email blocked locally");

  // 5) نجاح: يُرسل مرة واحدة بلا رسالة خطأ
  r = await attempt("ok", "owner@example.com", "Whatever123");
  assert(r.calls.length === 1, "success sent once");
  assert(!r.msg.includes("تعذر"), "no error on success: " + r.msg);

  console.log("LOGIN CLICK TEST OK");
})().catch(e => { console.error("FAIL", e.message); process.exit(1); });
