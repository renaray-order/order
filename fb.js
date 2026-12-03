// Firebase 連線（前台、後台共用）
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, signInAnonymously, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where,
  orderBy, onSnapshot, getDocs, serverTimestamp, writeBatch,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCR13ntr6zB2l2vWqblMZFiLHSmX4_qaAY",
  authDomain: "renaray-order.firebaseapp.com",
  projectId: "renaray-order",
  storageBucket: "renaray-order.firebasestorage.app",
  messagingSenderId: "527925264894",
  appId: "1:527925264894:web:b9ad73f124cc76580300af",
};
export const ADMIN_EMAIL = "doublecloud1021@gmail.com";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export function waitUser() {
  return new Promise((res) => { const off = onAuthStateChanged(auth, (u) => { off(); res(u); }); });
}
export async function ensureAnon() {
  const u = await waitUser();
  if (u) return u;
  return (await signInAnonymously(auth)).user;
}
export async function adminLogin() {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: "select_account" });
  return (await signInWithPopup(auth, p)).user;
}
export const logout = () => signOut(auth);
export const onUser = (cb) => onAuthStateChanged(auth, cb);
export const isAdminUser = (u) => !!u && u.email === ADMIN_EMAIL && u.emailVerified;

/* ---------- 設定 ---------- */
export async function getSettings() {
  const s = await getDoc(doc(db, "settings", "site"));
  return s.exists() ? s.data() : {};
}
export const saveSettings = (data) => setDoc(doc(db, "settings", "site"), data, { merge: true });

/* ---------- 菜單庫 ---------- */
export async function listMenus() {
  const s = await getDocs(query(collection(db, "menus"), orderBy("updatedAt", "desc")));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function saveMenu(menu) {
  const data = { ...menu, updatedAt: Date.now() };
  delete data.id;
  if (menu.id) { await setDoc(doc(db, "menus", menu.id), data); return menu.id; }
  return (await addDoc(collection(db, "menus"), data)).id;
}
export const deleteMenu = (id) => deleteDoc(doc(db, "menus", id));

/* ---------- 團購 ---------- */
export async function getGroup(code) {
  const s = await getDoc(doc(db, "groups", code));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}
export const watchGroup = (code, cb) => onSnapshot(doc(db, "groups", code), (s) => cb(s.exists() ? { id: s.id, ...s.data() } : null));
export async function listGroups() {
  const s = await getDocs(query(collection(db, "groups"), orderBy("createdAt", "desc")));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function createGroup(code, data) {
  const ref = doc(db, "groups", code);
  if ((await getDoc(ref)).exists()) throw new Error("這個團購代碼已經用過了，請換一個");
  await setDoc(ref, { ...data, createdAt: Date.now() });
}
export const updateGroup = (code, data) => updateDoc(doc(db, "groups", code), data);
export async function deleteGroup(code) {
  const s = await getDocs(collection(db, "groups", code, "orders"));
  const b = writeBatch(db);
  s.docs.forEach((d) => b.delete(d.ref));
  b.delete(doc(db, "groups", code));
  await b.commit();
}

/* ---------- 訂單 ---------- */
export const watchOrders = (code, cb, onErr) =>
  onSnapshot(collection(db, "groups", code, "orders"), (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr);
export const watchMyOrders = (code, uid, cb, onErr) =>
  onSnapshot(query(collection(db, "groups", code, "orders"), where("owner", "==", uid)),
    (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr);
export async function saveOrder(code, order) {
  const data = { owner: order.owner, name: order.name, items: order.items, note: order.note || "", updatedAt: Date.now(), paid: false };
  if (order.id) { await setDoc(doc(db, "groups", code, "orders", order.id), { ...data, createdAt: order.createdAt || Date.now() }); return order.id; }
  return (await addDoc(collection(db, "groups", code, "orders"), { ...data, createdAt: Date.now() })).id;
}
export const deleteOrder = (code, id) => deleteDoc(doc(db, "groups", code, "orders", id));
export const setPaid = (code, id, paid) => updateDoc(doc(db, "groups", code, "orders", id), { paid });

/* ---------- AI 菜單辨識（只有後台會載入） ---------- */
export const RECAPTCHA_SITE_KEY = "6LdxBz4uAAAAADEUnK5MkD5Pg-rKiamOb37EwJHi";
let appCheckReady = null;
function ensureAppCheck() {
  // App Check 只在後台使用 AI 辨識時才啟動，前台點餐不受影響
  if (!appCheckReady) {
    appCheckReady = import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js").then(
      ({ initializeAppCheck, ReCaptchaEnterpriseProvider }) =>
        initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true })
    );
  }
  return appCheckReady;
}

export async function aiReadMenu(files, prompt, models) {
  await ensureAppCheck();
  const { getAI, getGenerativeModel, GoogleAIBackend } = await import("https://www.gstatic.com/firebasejs/13.4.0/firebase-ai.js");
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const parts = [{ text: prompt }];
  for (const f of files) {
    const b64 = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(",")[1]);
      r.onerror = rej;
      r.readAsDataURL(f);
    });
    parts.push({ inlineData: { mimeType: f.type || "image/jpeg", data: b64 } });
  }
  let lastErr;
  for (const m of models) {
    try {
      const model = getGenerativeModel(ai, { model: m, generationConfig: { responseMimeType: "application/json", temperature: 0.1 } });
      const r = await model.generateContent(parts);
      return { text: r.response.text(), model: m };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}
