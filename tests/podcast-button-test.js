// اختبار زر بودكاست «تك الخليج»: فتح/إغلاق/fallback/رابط خبيث/عدم كسر الدخول.
// التشغيل بعد تثبيت jsdom في /tmp/sbtest: node tests/podcast-button-test.js
"use strict";
const fs = require("fs");
const path = require("path");
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require("jsdom")); }
catch (e) { ({ JSDOM, VirtualConsole } = require("/tmp/sbtest/node_modules/jsdom")); }
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const tick = ms => new Promise(r => setTimeout(r, ms || 120));
function assert(x, m) { if (!x) throw new Error(m); }

function makeDom(fetchImpl) {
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
      w.fetch = fetchImpl;
      w.firebase = {
        initializeApp() {},
        auth: () => ({ languageCode: "", onAuthStateChanged: () => {}, signOut: async () => {},
          signInWithEmailAndPassword: async () => ({ user: { uid: "u1" } }) }),
        firestore: () => ({ collection: coll, batch: () => ({ set() {}, update() {}, commit: async () => {} }) })
      };
    }
  });
}
const okJson = data => async () => ({ ok: true, json: async () => data });

(async () => {
  // 1) زر أعلى الصفحة + fallback عند فشل الجلب + إغلاق + الدخول سليم
  let fetched = "";
  let dom = makeDom(async url => { fetched = url; throw new Error("offline"); });
  let w = dom.window, d = w.document;
  await tick(200);
  const btn = d.getElementById("takPodcastBtn");
  assert(btn && btn.textContent.includes("▶ تك الخليج — أحدث حلقة"), "podcast button label");
  assert(btn.closest("header"), "button is at top of page (header)");
  assert(d.getElementById("appVersion").textContent.includes("1.0.1"), "patch version 1.0.1");
  btn.click(); await tick(200);
  assert(fetched === "https://halshuhib.github.io/netguard-pro/podcast/latest.json", "central latest.json fetched: " + fetched);
  const panel = d.getElementById("takPodcastPanel");
  assert(!panel.classList.contains("hidden"), "panel opens");
  const bodyText = d.getElementById("takPodcastBody").textContent;
  assert(bodyText.includes("تعذر جلب أحدث حلقة الآن"), "explicit failure message");
  assert(bodyText.includes("دفاع مقيد وثغرة مفتوحة ورقائق عملاقة"), "fallback title");
  const hrefs = [...d.querySelectorAll("#takPodcastBody a")].map(a => a.href);
  assert(hrefs.includes("https://www.instagram.com/reel/DhCaLt6sP-L/"), "fallback instagram: " + hrefs);
  assert(hrefs.includes("https://facebook.com/reel/1493011012938366/"), "fallback facebook: " + hrefs);
  assert(!d.querySelector("#takPodcastBody audio"), "no audio when audioUrl empty");
  d.getElementById("takPodcastClose").click(); await tick(50);
  assert(panel.classList.contains("hidden"), "panel closes");
  // الدخول لم ينكسر بعد الفتح والإغلاق
  d.getElementById("authBtn").click(); await tick(200);
  assert(d.querySelector('#modalBody form input[name="email"]'), "login form still opens");
  assert(typeof w.viewParent === "function" && typeof w.viewDriver === "function", "parent/driver views intact");
  dom.window.close();

  // 2) حلقة مركزية بصوت: مشغل بلا تشغيل تلقائي، وعنوان خبيث كنص فقط
  dom = makeDom(okJson({ title: "<img src=x onerror=alert(1)>حلقة", date: "2026-12-18",
    audioUrl: "https://example.com/ep.mp3", instagramUrl: "https://www.instagram.com/reel/ABC/" }));
  w = dom.window; d = w.document; await tick(200);
  d.getElementById("takPodcastBtn").click(); await tick(200);
  const audio = d.querySelector("#takPodcastBody audio");
  assert(audio && audio.src === "https://example.com/ep.mp3", "audio player with central audioUrl");
  assert(audio.preload === "none" && !audio.autoplay && audio.paused, "no autoplay");
  assert(!d.querySelector("#takPodcastBody img"), "title rendered as textContent, no injected img");
  assert(d.getElementById("takPodcastBody").textContent.includes("<img"), "malicious title shown literally");
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await tick(50);
  assert(d.getElementById("takPodcastPanel").classList.contains("hidden"), "Escape closes");
  dom.window.close();

  // 3) روابط خبيثة فقط (javascript/http/نطاق منتحل): تُرفض ويظهر fallback
  dom = makeDom(okJson({ title: "حلقة", date: "2026-12-18",
    audioUrl: "javascript:alert(1)", instagramUrl: "http://www.instagram.com/reel/X/",
    facebookUrl: "https://facebook.com.evil.example/reel/1/" }));
  w = dom.window; d = w.document; await tick(200);
  d.getElementById("takPodcastBtn").click(); await tick(200);
  const badHrefs = [...d.querySelectorAll("#takPodcastBody a")].map(a => a.href);
  assert(!badHrefs.some(h => h.startsWith("javascript:") || h.includes("evil.example") || h.startsWith("http://")),
    "malicious links rejected: " + badHrefs);
  assert(d.getElementById("takPodcastBody").textContent.includes("دفاع مقيد"), "fallback shown for malicious payload");
  assert(!d.querySelector("#takPodcastBody audio"), "no audio for javascript: URL");
  dom.window.close();

  console.log("PASS podcast-button-test: button/open/close/fallback/audio/no-autoplay/malicious-links/login-intact");
})().catch(e => { console.error("FAIL", e.message); process.exit(1); });
