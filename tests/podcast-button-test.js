// اختبار زر بودكاست «تك الخليج» v1.0.2: جلب مركزي عند التحميل وتجهيز صوت،
// نقرة أولى تشغّل فوراً داخل الصفحة، إيقاف/استئناف واضح، fallback مضمن نفس
// الحلقة، سماح anchor.fm/*.cloudfront.net فقط، خطأ صوت = رسالة وإعادة فقط
// بلا روابط خارجية، لا تشغيل تلقائي، وعدم كسر الدخول والأدوار.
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

const FALLBACK_TITLE = "أخبار التكنولوجيا اليومية: رقائق ووكلاء ومنافسة";
const FALLBACK_AUDIO = "https://anchor.fm/s/11b918a18/podcast/play/131630959/https%3A%2F%2Fd3ctxlq1ktw2nl.cloudfront.net%2Fstaging%2F2026-11-17%2F04701453-fa16-4ddf-999b-43ed8a205d77.mp3";
const LATEST_URL = "https://halshuhib.github.io/netguard-pro/podcast/latest.json";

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
      w.HTMLMediaElement.prototype.play = function () {
        this.__playCalls = (this.__playCalls || 0) + 1;
        Object.defineProperty(this, "paused", { value: false, configurable: true });
        this.dispatchEvent(new w.Event("play"));
        return Promise.resolve();
      };
      w.HTMLMediaElement.prototype.pause = function () {
        this.__pauseCalls = (this.__pauseCalls || 0) + 1;
        Object.defineProperty(this, "paused", { value: true, configurable: true });
        this.dispatchEvent(new w.Event("pause"));
      };
      w.HTMLMediaElement.prototype.load = function () {
        this.__loadCalls = (this.__loadCalls || 0) + 1;
      };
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
function noExternalLinks(d, label) {
  const anchors = [...d.querySelectorAll("#takPodcastBody a")];
  assert(anchors.length === 0, label + ": no external links in podcast panel, got " +
    anchors.map(a => a.href));
}

(async () => {
  let fetched = "";
  let dom = makeDom(async url => { fetched = url; throw new Error("offline"); });
  let w = dom.window, d = w.document;
  await tick(200);
  assert(fetched === LATEST_URL, "central latest.json fetched on load, before click: " + fetched);
  const btn = d.getElementById("takPodcastBtn");
  assert(btn && btn.textContent.includes("▶ تك الخليج — أحدث حلقة"), "podcast button label");
  assert(btn.closest("header"), "button is at top of page (header)");
  assert(d.getElementById("appVersion").textContent.includes("1.0.2"), "patch version 1.0.2");
  const audio = d.querySelector("#takPodcastBody audio");
  assert(audio, "audio prepared on load");
  assert(audio.src === FALLBACK_AUDIO, "fallback embedded same episode audio: " + audio.src);
  assert(d.getElementById("takPodcastBody").textContent.includes(FALLBACK_TITLE), "fallback title");
  assert(audio.preload === "metadata" && !audio.autoplay && audio.paused && !audio.__playCalls,
    "prepared but no autoplay");
  assert(d.getElementById("takPodcastPanel").classList.contains("hidden"), "panel hidden before click");
  noExternalLinks(d, "fallback");

  btn.click(); await tick(50);
  assert(!d.getElementById("takPodcastPanel").classList.contains("hidden"), "panel opens on first click");
  assert(audio.__playCalls === 1 && !audio.paused, "first click plays immediately in page");
  assert(btn.textContent.includes("إيقاف") && btn.getAttribute("aria-pressed") === "true",
    "header button shows clear stop state: " + btn.textContent);
  assert(d.getElementById("takPodcastToggle").textContent.includes("إيقاف مؤقت"),
    "in-panel toggle shows pause");
  assert(d.getElementById("takPodcastBody").textContent.includes("تعذر جلب أحدث حلقة الآن"),
    "explicit fetch-failure notice, fallback still plays");
  noExternalLinks(d, "playing fallback");

  btn.click(); await tick(50);
  assert(audio.paused && audio.__pauseCalls >= 1, "header click pauses");
  assert(btn.textContent.includes("استئناف") && btn.getAttribute("aria-pressed") === "false",
    "header button shows clear resume state: " + btn.textContent);
  assert(d.getElementById("takPodcastToggle").textContent.includes("استئناف التشغيل"),
    "in-panel toggle shows resume");
  d.getElementById("takPodcastToggle").click(); await tick(50);
  assert(!audio.paused && audio.__playCalls === 2, "in-panel toggle resumes");

  d.getElementById("takPodcastClose").click(); await tick(50);
  assert(d.getElementById("takPodcastPanel").classList.contains("hidden"), "panel closes");
  assert(audio.paused, "close pauses audio");
  d.getElementById("authBtn").click(); await tick(200);
  assert(d.querySelector('#modalBody form input[name="email"]'), "login form still opens");
  assert(typeof w.viewParent === "function" && typeof w.viewDriver === "function",
    "parent/driver views intact");
  dom.window.close();

  const cfAudio = "https://d3ctxlq1ktw2nl.cloudfront.net/staging/ep.mp3";
  dom = makeDom(okJson({ title: "<img src=x onerror=alert(1)>حلقة", date: "2026-12-18",
    audioUrl: cfAudio, instagramUrl: "https://www.instagram.com/reel/ABC/" }));
  w = dom.window; d = w.document; await tick(200);
  let a2 = d.querySelector("#takPodcastBody audio");
  assert(a2 && a2.src === cfAudio, "central cloudfront audio prepared on load: " + (a2 && a2.src));
  assert(!a2.autoplay && a2.paused && !a2.__playCalls, "central audio: no autoplay");
  assert(!d.querySelector("#takPodcastBody img"), "title rendered as textContent, no injected img");
  assert(d.getElementById("takPodcastBody").textContent.includes("<img"), "malicious title shown literally");
  noExternalLinks(d, "central cloudfront (instagram ignored)");
  d.getElementById("takPodcastBtn").click(); await tick(50);
  assert(a2.__playCalls === 1 && !a2.paused, "central episode plays on first click");
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await tick(50);
  assert(d.getElementById("takPodcastPanel").classList.contains("hidden"), "Escape closes");
  assert(a2.paused, "Escape pauses audio");
  dom.window.close();

  for (const bad of [
    "https://example.com/ep.mp3",
    "https://www.instagram.com/reel/ABC/",
    "javascript:alert(1)",
    "http://anchor.fm/ep.mp3",
    "https://anchor.fm.evil.example/ep.mp3",
    "https://cloudfront.net.evil.example/ep.mp3",
    "https://evilcloudfront.net/ep.mp3"
  ]) {
    dom = makeDom(okJson({ title: "حلقة", date: "2026-12-18", audioUrl: bad,
      instagramUrl: "https://www.instagram.com/reel/ABC/",
      facebookUrl: "https://facebook.com/reel/1/" }));
    w = dom.window; d = w.document; await tick(200);
    const a3 = d.querySelector("#takPodcastBody audio");
    assert(a3 && a3.src === FALLBACK_AUDIO, "non-allowlisted audio rejected, fallback kept: " + bad);
    assert(d.getElementById("takPodcastBody").textContent.includes(FALLBACK_TITLE),
      "fallback title for bad payload: " + bad);
    noExternalLinks(d, "bad payload " + bad);
    dom.window.close();
  }

  dom = makeDom(okJson({ title: "حلقة مركزية", date: "2026-12-18",
    audioUrl: "https://anchor.fm/s/11b918a18/podcast/play/1/ep.mp3" }));
  w = dom.window; d = w.document; await tick(200);
  const a4 = d.querySelector("#takPodcastBody audio");
  assert(a4.src.startsWith("https://anchor.fm/"), "anchor.fm audio allowed");
  d.getElementById("takPodcastBtn").click(); await tick(50);
  assert(a4.__playCalls === 1, "plays before error");
  a4.dispatchEvent(new w.Event("error")); await tick(50);
  const bodyText = d.getElementById("takPodcastBody").textContent;
  assert(bodyText.includes("تعذر تشغيل الحلقة الآن"), "audio error shows clear message");
  const retry = d.getElementById("takPodcastRetry");
  assert(retry && retry.textContent.includes("إعادة المحاولة"), "retry button shown on audio error");
  assert(!retry.closest(".hidden"), "retry visible on audio error");
  noExternalLinks(d, "audio error");
  const loadsBefore = a4.__loadCalls || 0;
  retry.click(); await tick(50);
  assert((a4.__loadCalls || 0) > loadsBefore, "retry reloads audio");
  assert(a4.__playCalls === 2 && !a4.paused, "retry plays again in page");
  assert(retry.closest(".hidden"), "error box hidden after retry");
  dom.window.close();

  console.log("PASS podcast-button-test: load-fetch/prepared/first-click-play/pause-resume/fallback/allowlist/audio-error-retry/no-external-links/no-autoplay/login-intact v1.0.2");
})().catch(e => { console.error("FAIL", e.message); process.exit(1); });
