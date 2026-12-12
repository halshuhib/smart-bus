/* اختبارات منطق محولات بيانات Firestore وقواعدها نصياً.
   التشغيل: node tests/firestore-data.test.js */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const rules = fs.readFileSync(path.join(root, "firestore.rules"), "utf8");

// فحص نحو السكربت الرئيسي كاملاً دون تنفيذه
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
new vm.Script(scripts[scripts.length - 1]);
console.log("✓ node syntax: السكربت الرئيسي سليم");

// استخراج محولات البيانات النقية وتنفيذها معزولة
const start = html.indexOf("/*__CLOUD_ADAPTERS_START__*/");
const end = html.indexOf("/*__CLOUD_ADAPTERS_END__*/");
assert(start >= 0 && end > start, "علامات محولات البيانات موجودة");
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(html.slice(start, end) +
  "\nthis.__api={decomposeState,composeState,diffDocs,canWritePath,writeAllowedByKeys,TENANT_SUBCOLLECTIONS};", sandbox);
const { decomposeState, composeState, diffDocs, canWritePath, writeAllowedByKeys } = sandbox.__api;

const state = {
  plans: [{ id: "plan_pro", name: "الاحترافية", price: 499, maxBuses: 15, maxStudents: 600, maxDrivers: 15 }],
  ads: [{ id: "ad1", advertiser: "مكتبة", active: true, paid: true }],
  subscriptions: [{ id: "sub1", tenantId: "t1", planId: "plan_pro", amount: 499, status: "مدفوع" }],
  settings: { schoolYearStart: "2026-08-23", schoolYearEnd: "2027-06-30", extraAdFee: 100,
    currentAcademicYearId: "year_2026_2027",
    academicYears: [{ id: "year_2026_2027", name: "2026/2027", startsAt: "2026-08-23", endsAt: "2027-06-30", status: "current" }] },
  parentProfiles: [{ id: "pp1", uid: "uid_parent", tenantId: "t1", name: "أبو سارة",
    phone: "0551112233", email: "parent@example.com",
    addresses: [{ id: "addr1", label: "المنزل", lat: 25.38, lng: 49.66, isDefault: true }] }],
  schoolRegistry: [{ id: "reg1", refId: "reg1", name: "ثانوية طارق بن زياد", city: "الأحساء",
    status: "pending", addedByTenantId: "t1", lat: 25.39, lng: 49.59 }],
  schoolRegistryOverrides: { reg_old: { archived: true, mergedInto: "reg1" } },
  lastBackupAt: "2026-12-12T00:00:00.000Z",
  tenants: [{
    id: "t1", name: "شركة النقل", type: "شركة", planId: "plan_pro", status: "نشط",
    startsAt: "2026-08-23", endsAt: "2027-06-30", contactEmail: "co@example.com", contactPhone: "0550000000",
    discounts: { general: { month: "", pct: 0 }, earlyBirdPct: 10, fullTermPct: 15 },
    schools: [{ id: "s1", refId: "reg1", name: "ثانوية طارق بن زياد", monthlyFee: 350 }],
    buses: [{ id: "b1", plate: "أ ب ج 1234", capacity: 30, driverId: "d1", liveLat: 25.38, liveLng: 49.66, liveAt: "07:00" }],
    drivers: [{ id: "d1", name: "محمد", email: "driver@example.com", busId: "b1" }],
    students: [{ id: "st1", name: "سارة", schoolId: "s1", busId: "b1", status: "approved",
      parentUid: "uid_parent", parentEmail: "Parent@Example.com", parentProfileId: "pp1" }],
    holidays: [{ id: "h1", name: "إجازة", date: "2027-01-04" }],
    payments: [{ id: "p1", studentId: "st1", month: "2026-12", amount: 350, type: "سداد" }],
    notes: [{ id: "n1", studentId: "st1", text: "ملاحظة", read: false }],
    adsOwn: [{ id: "tad1", advertiser: "شركة النقل", free: true, active: true }],
    attendance: { "2026-12-12": { st1: true } },
    yearArchives: [{ id: "ya1", yearId: "year_2025_2026", students: [] }]
  }]
};

const docs = decomposeState(state);
// مستندات منفصلة لا حالة واحدة
["platform/settings", "academicYears/year_2026_2027", "plans/plan_pro", "ads/ad1",
 "subscriptions/sub1", "schoolRegistry/reg1", "parentProfiles/uid_parent",
 "tenants/t1", "tenants/t1/private/core", "tenants/t1/schools/s1", "tenants/t1/buses/b1",
 "tenants/t1/drivers/d1", "tenants/t1/students/st1", "tenants/t1/payments/p1",
 "tenants/t1/notes/n1", "tenants/t1/holidays/h1", "tenants/t1/adsOwn/tad1",
 "tenants/t1/attendance/2026-12-12", "tenants/t1/yearArchives/ya1"
].forEach(p => assert(docs[p], "مستند موجود: " + p));
assert(!docs["tenants/t1"].discounts, "الخصومات ليست في مستند المشترك المقروء للمسجلين");
assert.strictEqual(docs["tenants/t1/private/core"].discounts.earlyBirdPct, 10);
assert.strictEqual(docs["tenants/t1/payments/p1"].parentUid, "uid_parent");
assert.strictEqual(docs["tenants/t1/payments/p1"].parentEmail, "parent@example.com");
assert.strictEqual(JSON.stringify(docs["tenants/t1/buses/b1"].parentUids), JSON.stringify(["uid_parent"]));
assert.strictEqual(JSON.stringify(docs["tenants/t1/attendance/2026-12-12"].parentEmails), JSON.stringify(["parent@example.com"]));
console.log("✓ decompose: مستندات منفصلة وربط ولي الأمر والخصومات الخاصة");

// رحلة ذهاب وعودة
const back = composeState(docs);
assert.strictEqual(back.tenants.length, 1);
assert.strictEqual(back.tenants[0].students[0].name, "سارة");
assert.strictEqual(back.tenants[0].attendance["2026-12-12"].st1, true);
assert.strictEqual(back.tenants[0].discounts.fullTermPct, 15);
assert.strictEqual(back.settings.academicYears[0].id, "year_2026_2027");
assert.strictEqual(back.schoolRegistry[0].status, "pending");
assert.strictEqual(back.parentProfiles[0].addresses[0].isDefault, true);
assert.strictEqual(back.lastBackupAt, "2026-12-12T00:00:00.000Z");
// حضور مؤرشف لا يعود
const docsArch = JSON.parse(JSON.stringify(docs));
docsArch["tenants/t1/attendance/2026-12-12"].archived = true;
assert.strictEqual(JSON.stringify(composeState(docsArch).tenants[0].attendance), "{}");
console.log("✓ compose: تركيب الحالة والحضور المؤرشف لا يعود");

// الفروق: جديد ومتغير ومختفٍ يُؤرشف دون حذف، والمؤرشف أصلاً يُترك
const next = JSON.parse(JSON.stringify(docs));
next["tenants/t1/students/st1"].grade = "الرابع";
next["tenants/t1/students/st2"] = { id: "st2", name: "خالد", status: "pending" };
delete next["tenants/t1/notes/n1"];
const prev = JSON.parse(JSON.stringify(docs));
prev["tenants/t1/holidays/h_old"] = { id: "h_old", archived: true };
const diff = diffDocs(prev, next, "2026-12-12T01:00:00.000Z");
assert(diff.writes.some(w => w.path === "tenants/t1/students/st1" && !w.isNew));
assert(diff.writes.some(w => w.path === "tenants/t1/students/st2" && w.isNew));
assert.strictEqual(diff.archives.length, 1);
assert.strictEqual(diff.archives[0].path, "tenants/t1/notes/n1");
assert.strictEqual(diff.archives[0].data.archived, true);
assert(!diff.archives.some(a => a.path.includes("h_old")));
console.log("✓ diff: كتابة الفروق وأرشفة المختفي دون حذف");

// صلاحيات الكتابة من العميل بحسب الدور
const owner = { role: "owner", uid: "o", tenantId: "" };
const tenant = { role: "tenant", uid: "u1", tenantId: "t1" };
const driver = { role: "driver", uid: "u2", tenantId: "t1" };
const parent = { role: "parent", uid: "uid_parent", tenantId: "t1" };
assert.strictEqual(canWritePath("plans/plan_pro", owner), true);
assert.strictEqual(canWritePath("tenants/t1/students/st1", tenant), true);
assert.strictEqual(canWritePath("tenants/t2/students/st1", tenant), false);
assert.strictEqual(canWritePath("schoolRegistry/reg2", tenant), "createOnly");
assert.strictEqual(canWritePath("plans/plan_pro", tenant), false);
assert.strictEqual(canWritePath("subscriptions/sub1", tenant), true);
assert.strictEqual(canWritePath("tenants/t1/attendance/2026-12-12", driver), true);
assert.strictEqual(canWritePath("tenants/t1/buses/b1", driver), true);
assert.strictEqual(canWritePath("tenants/t1/students/st1", driver), false);
assert.strictEqual(canWritePath("parentProfiles/uid_parent", parent), true);
assert.strictEqual(canWritePath("parentProfiles/other", parent), false);
assert.strictEqual(canWritePath("tenants/t1/payments/p2", parent), true);
assert.strictEqual(canWritePath("tenants/t1/buses/b1", parent), false);
assert.strictEqual(canWritePath("tenants/t1/students/st1", { role: "visitor" }), false);
assert.strictEqual(writeAllowedByKeys("tenants/t1/students/st1",
  { id: "st1", status: "awaiting_bus" }, { id: "st1", status: "approved" }, parent), false);
assert.strictEqual(writeAllowedByKeys("tenants/t1/students/st1",
  { id: "st1", parentPhone: "055" }, { id: "st1", parentPhone: "056" }, parent), true);
assert.strictEqual(writeAllowedByKeys("tenants/t1/buses/b1",
  { id: "b1", capacity: 9 }, { id: "b1", capacity: 30 }, driver), false);
assert.strictEqual(writeAllowedByKeys("tenants/t1",
  { id: "t1", planId: "x" }, { id: "t1", planId: "y" }, tenant), false);
console.log("✓ canWritePath: عزل الأدوار في العميل وحارس حقول الكتابة");

// القواعد نصياً
assert(!/allow delete: if (true|isOwner)/.test(rules), "لا حذف مسموحاً لأحد");
assert((rules.match(/allow delete: if false;/g) || []).length >= 15, "الحذف مرفوض في كل المجموعات");
["platform/settings", "academicYears", "plans", "ads", "subscriptions", "schoolRegistry",
 "parentProfiles", "users", "tenants", "schools", "buses", "drivers", "students",
 "payments", "notes", "holidays", "adsOwn", "attendance", "yearArchives", "private"
].forEach(c => assert(rules.includes("match /" + c), "قاعدة للمجموعة: " + c));
assert(rules.includes("halshuhiyb@gmail.com"), "بريد المالك في القواعد");
assert(rules.includes("hasOnly(['liveLat', 'liveLng', 'liveAt'])"), "السائق يحدّث موقع باصه فقط");
assert(rules.includes("request.resource.data.status == 'pending'"), "طلب ولي الأمر معلق ومدرسة المشترك بانتظار الاعتماد");
assert(rules.includes("request.resource.data.addedByTenantId == myTenant()"), "إضافة السجل من مشتركها");
assert(rules.includes("match /{document=**}"), "رفض كل ما عدا النموذج");
assert(!/allow read, write: if true/.test(rules), "لا فتح عام");
console.log("✓ firestore.rules: النموذج كامل ولا حذف ولا فتح عام");


/* مزامنة الفروق بمحاكاة Firestore: كتابة المتغير فقط وأرشفة المختفي */
(async () => {
  const layerStart = html.indexOf("/*__CLOUD_ADAPTERS_START__*/");
  const layerEnd = html.indexOf("function setTheme(name){");
  const writes = [];
  const mockRef = path => ({
    path,
    collection: name => ({ doc: id => mockRef(path + "/" + name + "/" + id) })
  });
  const mockDb = {
    collection: name => ({ doc: id => mockRef(name + "/" + id) }),
    batch: () => {
      const ops = [];
      return {
        set: (ref, data, opts) => ops.push({ path: ref.path, data, merge: !!(opts && opts.merge) }),
        commit: async () => { writes.push(...ops); }
      };
    }
  };
  const sb = {
    console, setTimeout, clearTimeout,
    db: mockDb, alert: () => {},
    today: () => "2026-12-12",
    platformDefaults: () => ({plans: state.plans, settings: state.settings}), normalizeState: () => {},
    activeOnly: list => (list || []).filter(x => x && !x.archived),
    render: () => {}, updateBusMarker: () => false, role: "tenant"
  };
  vm.createContext(sb);
  vm.runInContext(html.slice(layerStart, layerEnd), sb);
  sb.state = JSON.parse(JSON.stringify(state));
  await vm.runInContext(`(async () => {
    cloudSession = true;
    cloudCtx = { role: "tenant", uid: "u1", tenantId: "t1" };
    cloudSnapshot = decomposeState(state);
    state.tenants[0].students[0].grade = "الرابع";
    state.tenants[0].notes = [];
    state.plans[0].price = 1;
    await flushCloudSync();
  })()`, sb);
  const paths = writes.map(w => w.path).sort();
  assert(paths.includes("tenants/t1/students/st1"), "كُتب الطالب المتغير");
  assert(paths.includes("tenants/t1/notes/n1"), "أُرشفت الملاحظة المختفية");
  assert(writes.find(w => w.path === "tenants/t1/notes/n1").merge, "الأرشفة دمج لا حذف");
  assert(!paths.includes("plans/plan_pro"), "المشترك لا يكتب الخطط");
  assert(!paths.includes("tenants/t1/buses/b1"), "غير المتغير لا يُكتب");
  console.log("✓ flushCloudSync: فروق فقط، أرشفة بالدمج، وفلترة صلاحيات الدور");
  console.log("\nاكتملت كل الاختبارات بنجاح.");
})().catch(e => { console.error(e); process.exit(1); });

// منتج فعلي: لا مستخدمون افتراضيون ولا وضع تجريبي ولا تصفير ولا تبديل دور
["DEMO_USERS","demoLogin","demoUsersPanel","demoSession","demoMode","seedDemoState","seedState",
 "switchRole","resetDataStep1","roleSelect","smartBusDemoStateV1","smartBusStateV1",
 "مستخدمون افتراضيون للتجربة","حساب تجريبي","تصفير البيانات","تبديل الدور التجريبي",
 "demo-owner@example.com","demo-parent@example.com","0551112233"
].forEach(x => assert(!html.includes(x), "لا مرجع تجريبي متبقٍ: " + x));
assert(html.includes("function showLogin()"), "الدخول الحقيقي موجود");
assert(html.includes("doParentSignup"), "إنشاء ولي الأمر موجود");
assert(html.includes("submitSubscribe"), "طلب الاشتراك موجود");
assert(html.includes("smartBusTheme"), "الثيمات باقية");
assert(html.includes("إظهار أو إخفاء كلمة المرور"), "عين كلمة المرور باقية");
console.log("✓ منتج فعلي: لا تجريبي، والدخول والاشتراك والثيمات والعين باقية");

// خطط الزائر قبل زرعها سحابياً: تظهر الافتراضية فوراً دون إدخالها في state
{
  const start = html.indexOf("function platformDefaults()");
  const end = html.indexOf("/* ---------- ملف ولي الأمر");
  const sb2 = { console };
  vm.createContext(sb2);
  vm.runInContext(`
    const isActive = x => x && !x.archived;
    const activeOnly = list => (list || []).filter(isActive);
    ${html.slice(start, end)}
    state = emptyState();
  `, sb2);
  const shown = vm.runInContext("visiblePlans()", sb2);
  assert(shown.length === 3, "ثلاث خطط افتراضية تظهر للزائر عند فراغ plans");
  assert(shown.map(p => p.id).join(",") === "plan_basic,plan_pro,plan_individual", "معرفات الخطط الافتراضية ثابتة لتطابق الزرع لاحقاً");
  assert(vm.runInContext("state.plans.length", sb2) === 0, "العرض لا يدخل الخطط في state فلا تُكتب سحابياً بغير المالك");
  assert(vm.runInContext('planById("plan_pro").maxBuses', sb2) === 15, "طلب الاشتراك يجد الخطة الافتراضية وحدودها");
  assert(vm.runInContext('planById("nope")', sb2) === null, "خطة غير موجودة ترد null");
  vm.runInContext('state.plans = [{id:"plan_custom",name:"مخصصة",price:1,maxBuses:1,maxStudents:1,maxDrivers:1}]', sb2);
  assert(vm.runInContext("visiblePlans()[0].id", sb2) === "plan_custom", "الخطط السحابية تتقدم على الافتراضية متى وُجدت");
  assert(html.includes('onclick="scrollToPlans()">اختر خطتك واشترك</button>'), "زر اختر خطتك يمرر لقسم الخطط");
  assert(html.includes("${visiblePlans().map(p=>"), "قسم الخطط يعرض visiblePlans");
  assert(html.includes("const p=planById(planId);"), "نموذج طلب الاشتراك يفتح بالخطة الافتراضية");
  console.log("✓ خطط افتراضية للزائر قبل الزرع، وزر اشتراك فاعل");
}

// معالج ولي الأمر وقواعد الجنس والمرحلة والباص: سلسلة كاملة بابنين بمرحلتين مختلفتين
{
  const gStart = html.indexOf("/*__GENDER_RULES_START__*/");
  const gEnd = html.indexOf("/*__GENDER_RULES_END__*/");
  assert(gStart >= 0 && gEnd > gStart, "علامات قواعد الجنس موجودة");
  const sb3 = { console };
  vm.createContext(sb3);
  vm.runInContext(`
    const isActive = x => x && !x.archived;
    const activeOnly = list => (list || []).filter(isActive);
    const isValidNationalId = v => /^\\d{10}$/.test(String(v || "").trim());
    const finiteCoord = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };
    const hasCoords = x => x && finiteCoord(x.lat) !== null && finiteCoord(x.lng) !== null;
    const activeAddresses = p => activeOnly(p ? p.addresses : []);
    const approvedStudents = t => activeOnly(t.students).filter(s => !s.status || s.status === "approved");
    ${html.slice(gStart, gEnd)}
  `, sb3);
  const run = code => vm.runInContext(code, sb3);

  // ولي أمر جديد: المعالج ناقص حتى السكن الافتراضي على الخريطة وبيانات الأبناء
  run(`profile = { name: "أبو ليان", phone: "0551112233", addresses: [], children: [] };`);
  assert.strictEqual(run("parentWizardState(profile).complete"), false, "المعالج يمنع الاختيار قبل الإكمال");
  run(`profile.addresses.push({ id: "addr1", label: "المنزل", lat: 25.38, lng: 49.66, isDefault: true });`);
  assert.strictEqual(run("parentWizardState(profile).complete"), false, "بلا أبناء لا يكتمل المعالج");
  // ابنة طفولة مبكرة وابن ابتدائي، الصورة اختيارية
  run(`profile.children.push(
    { id: "c1", nationalId: "1100000001", firstName: "ليان", gender: "أنثى", stage: "طفولة مبكرة", contactPhone: "0551112233", photoUrl: "" },
    { id: "c2", nationalId: "1100000002", firstName: "فهد", gender: "ذكر", stage: "ابتدائي", contactPhone: "+966551112233", photoUrl: "" });`);
  assert.strictEqual(run("parentWizardState(profile).complete"), true, "يكتمل المعالج بالسكن وابنين مكتملين");
  run(`profile.children[1].contactPhone = "123";`);
  assert.strictEqual(run("parentWizardState(profile).complete"), false, "جوال تواصل غير صحيح يوقف المعالج");
  run(`profile.children[1].contactPhone = "0551112233";`);

  // المدارس الظاهرة لكل ابن: مرحلته وجنسه فقط، والطفولة المبكرة مختلطة
  run(`schools = [
    { name: "روضة النور", stage: "طفولة مبكرة", gender: "بنين وبنات" },
    { name: "ابتدائية البنين", stage: "ابتدائي", gender: "بنين" },
    { name: "ابتدائية البنات", stage: "ابتدائي", gender: "بنات" },
    { name: "ثانوية البنات", stage: "ثانوي", gender: "بنات" },
    { name: "جامعة البنين", stage: "جامعة", gender: "بنين" }];`);
  assert.strictEqual(run(`schools.filter(x => schoolMatchesChild(x, profile.children[0])).map(x => x.name).join(",")`),
    "روضة النور", "ابنة الطفولة المبكرة لا ترى إلا مدرستها المختلطة");
  assert.strictEqual(run(`schools.filter(x => schoolMatchesChild(x, profile.children[1])).map(x => x.name).join(",")`),
    "ابتدائية البنين", "ابن الابتدائي لا يرى إلا مدارس مرحلته وجنسه");

  // شركة تخدم المدرستين، واعتماد كل ابن على باص متوافق ومنع الباص المخالف
  run(`tenant = { schools: [
      { id: "s_early", name: "روضة النور", stage: "طفولة مبكرة", gender: "بنين وبنات", monthlyFee: 300 },
      { id: "s_boys", name: "ابتدائية البنين", stage: "ابتدائي", gender: "بنين", monthlyFee: 350 },
      { id: "s_girls", name: "ابتدائية البنات", stage: "ابتدائي", gender: "بنات", monthlyFee: 350 }],
    buses: [
      { id: "b_early", plate: "روضة", capacity: 20, schoolId: "s_early" },
      { id: "b_boys", plate: "بنين", capacity: 20, schoolId: "s_boys" },
      { id: "b_girls", plate: "بنات", capacity: 20, schoolId: "s_girls" }],
    students: [
      { id: "st1", name: "ليان", gender: "أنثى", stage: "طفولة مبكرة", schoolId: "s_early", busId: "", status: "pending", homeLat: 25.38, homeLng: 49.66 },
      { id: "st2", name: "فهد", gender: "ذكر", stage: "ابتدائي", schoolId: "s_boys", busId: "", status: "pending", homeLat: 25.39, homeLng: 49.67 },
      { id: "st3", name: "سارة", gender: "أنثى", stage: "ابتدائي", schoolId: "s_girls", busId: "b_girls", status: "approved" }] };`);
  assert(run(`busGenderConflict(tenant, "b_girls", tenant.students[1], "st2")`).includes("لا يمكن جمع الجنسين")
    || run(`busGenderConflict(tenant, "b_girls", tenant.students[1], "st2")`).includes("لا يناسب"),
    "يُمنع تعيين الابن لباص بنات الابتدائي");
  assert.strictEqual(run(`busGenderConflict(tenant, "b_early", tenant.students[0], "st1")`), "",
    "ابنة الطفولة المبكرة تُقبل في باص مدرستها المختلطة");
  assert.strictEqual(run(`busGenderConflict(tenant, "b_boys", tenant.students[1], "st2")`), "",
    "ابن الابتدائي يُقبل في باص بنين مرحلته");
  // اعتماد الاثنين: يظهران في ركاب باصيهما (المسار والحضور) وماليتهما بسعر مدرسة كل منهما
  run(`tenant.students[0].busId = "b_early"; tenant.students[0].status = "approved";
       tenant.students[1].busId = "b_boys"; tenant.students[1].status = "approved";`);
  assert.strictEqual(run(`approvedStudents(tenant).filter(x => x.busId === "b_early").length`), 1, "الابنة في مسار باصها وحضوره");
  assert.strictEqual(run(`approvedStudents(tenant).filter(x => x.busId === "b_boys").length`), 1, "الابن في مسار باصه وحضوره");
  assert.strictEqual(run(`tenant.schools.find(x => x.id === tenant.students[0].schoolId).monthlyFee`), 300, "مالية الابنة بسعر مدرستها");
  assert.strictEqual(run(`tenant.schools.find(x => x.id === tenant.students[1].schoolId).monthlyFee`), 350, "مالية الابن بسعر مدرسته");
  // طفل طفولة مبكرة آخر من الجنس الآخر يقبل في الباص المختلط نفسه، وابتدائي لا يقبل
  assert.strictEqual(run(`busGenderConflict(tenant, "b_early",
    { firstName: "عمر", gender: "ذكر", stage: "طفولة مبكرة" }, "")`), "",
    "جمع الجنسين مسموح لطلاب الطفولة المبكرة فقط");
  assert(run(`busGenderConflict(tenant, "b_early",
    { firstName: "نورة", gender: "أنثى", stage: "ابتدائي" }, "")`) !== "",
    "طالبة ابتدائي لا تُجمع في باص الطفولة المبكرة");
  console.log("✓ معالج ولي الأمر وقواعد الجنس: سلسلة كاملة بابنين ومنع باص مخالف");

  // ترابط الواجهات والقواعد نصياً
  assert(html.includes("parentWizardCard(profile,wizard)"), "المعالج يظهر قبل اختيار المدرسة والشركة");
  assert(html.includes("اختيار المدرسة والشركة لكل ابن"), "اختيار مدرسة وشركة لكل ابن محفوظ");
  assert(html.includes("busGenderConflict(t,busId,s,s.id)"), "الاعتماد يفرض قاعدة جنس الباص");
  assert(html.includes("busGenderConflict(t,newBusId,candidate,id||\"\")"), "حفظ المشترك ونقله يفرض قاعدة جنس الباص");
  assert(html.includes('["الجنس",s.gender||""]') && html.includes('["جوال تواصل الطفل",s.contactPhone||""]'),
    "بطاقة الطالب بالجنس وجوال التواصل");
  assert(html.includes("tenantParentProfiles(t)"), "نسخة المشترك تشمل ملفات أولياء أموره وأبناءهم");
  assert(rules.includes("request.resource.data.gender in ['ذكر', 'أنثى']"), "قواعد Firestore تفرض جنس طلب ولي الأمر");
  assert(rules.includes("'طفولة مبكرة', 'ابتدائي', 'متوسط', 'ثانوي', 'جامعة'"), "قواعد Firestore تفرض مرحلة الطالب");
  console.log("✓ ترابط البيانات: معالج واعتماد وحفظ وبطاقة ونسخة احتياطية وقواعد");
}
