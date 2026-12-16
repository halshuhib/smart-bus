// اختبار تحميل بيانات المالك بعد دخول ناجح بمحاكاة Firebase؛ لا حسابات حقيقية.
// التشغيل بعد تثبيت jsdom في /tmp/sbtest: node tests/owner-load-test.js
"use strict";
const fs = require("fs");
const path = require("path");
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require("jsdom")); }
catch (e) { ({ JSDOM, VirtualConsole } = require("/tmp/sbtest/node_modules/jsdom")); }
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const tick = ms => new Promise(r => setTimeout(r, ms || 150));
function assert(x, m) { if (!x) throw new Error(m); }
const denied = () => { const e = new Error("denied"); e.code = "permission-denied"; return e; };

function makeDom(scenario, rec) {
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => console.log("JSDOMERR", (e.detail && e.detail.stack) || e.message));
  const emptySnap = { docs: [], empty: true, size: 0, forEach() {} };
  const coll = name => {
    const q = {
      where: () => q, orderBy: () => q, limit: () => q,
      get: async () => emptySnap,
      doc: id => ({
        id,
        get: async () => {
          if (name === "users" && scenario === "denied") throw denied();
          if (name === "users" && scenario === "wrong-role")
            return { exists: true, data: () => ({ email: "halshuhiyb@gmail.com", name: "حسين", role: "parent", tenantId: "", studentIds: [] }) };
          return { exists: false, data: () => undefined };
        },
        set: async (data, opts) => {
          rec.sets.push([name + "/" + id, data, opts || null]);
          if (scenario === "denied") throw denied();
        },
        update: async () => {}, onSnapshot: () => () => {}
      }),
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
      w.alert = t => rec.alerts.push(String(t)); w.confirm = () => true;
      w.firebase = {
        initializeApp() {},
        auth: () => ({
          languageCode: "", onAuthStateChanged: () => {}, signOut: async () => {},
          signInWithEmailAndPassword: async email =>
            ({ user: { uid: "ownerUid1", email, displayName: "" } })
        }),
        firestore: () => ({
          collection: coll,
          batch: () => ({ set: (ref, data) => rec.batch.push(data), update() {}, commit: async () => { rec.commits++; } })
        })
      };
    }
  });
}

async function login(scenario) {
  const rec = { sets: [], batch: [], commits: 0, alerts: [] };
  const dom = makeDom(scenario, rec);
  const w = dom.window, d = w.document;
  await tick(200);
  w.showLogin();
  const form = d.querySelector("#modalBody form");
  form.querySelector('input[name="email"]').value = "halshuhiyb@gmail.com";
  form.querySelector('input[name="password"]').value = "Whatever123";
  form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await tick(400);
  const text = d.body.textContent || "";
  dom.window.close();
  return { rec, text };
}

(async () => {
  // 1) ملف users غائب لمعرّف المالك الحالي: يُنشأ بدور owner ويدخل لوحته
  let r = await login("missing");
  const created = r.rec.sets.find(s => s[0] === "users/ownerUid1");
  assert(created && created[1].role === "owner" && created[1].email === "halshuhiyb@gmail.com",
    "owner profile created: " + JSON.stringify(r.rec.sets));
  assert(r.text.includes("تسجيل الخروج"), "owner signed in after profile repair");
  assert(!r.rec.alerts.join(" ").includes("تعذر تحميل"), "no load alert: " + r.rec.alerts);

  // 2) ملف موجود بدور خاطئ: يُصلح إلى owner بدمج لا بحذف
  r = await login("wrong-role");
  const fixed = r.rec.sets.find(s => s[0] === "users/ownerUid1");
  assert(fixed && fixed[1].role === "owner" && fixed[2] && fixed[2].merge === true,
    "wrong role repaired with merge: " + JSON.stringify(r.rec.sets));
  assert(r.text.includes("تسجيل الخروج"), "owner signed in after role repair");

  // 3) قواعد ترفض كل شيء: رسالة دقيقة بالرمز، لا لوم لكلمة المرور
  r = await login("denied");
  const a = r.rec.alerts.join(" ");
  assert(a.includes("permission-denied") && a.includes("دخلت بنجاح"), "precise denied alert: " + a);
  assert(a.includes("قواعد Firestore"), "alert names rules fix: " + a);

  console.log("OWNER LOAD TEST OK");
})().catch(e => { console.error("FAIL", e.message); process.exit(1); });
