// Kết nối tài khoản + lưu tiến độ lên Firebase (Authentication + Cloud Firestore).
// Tên đăng nhập được ánh xạ thành một địa chỉ email nội bộ để dùng Email/Password của Firebase;
// không có email nào được gửi đi.
const SDK = "13.2.0";
const LOGIN_DOMAIN = "toeic24ngay.app";
const toEmail = (username) => `${username}@${LOGIN_DOMAIN}`;
const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

async function connectFirebase(cfg) {
  const base = `https://www.gstatic.com/firebasejs/${SDK}/`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(base + "firebase-app.js"),
    import(base + "firebase-auth.js"),
    import(base + "firebase-firestore.js"),
  ]);
  const app = appMod.initializeApp(cfg);
  const auth = authMod.getAuth(app);
  const db = fsMod.getFirestore(app);
  const asUser = (u) => (u ? { uid: u.uid, username: u.displayName || (u.email || "").split("@")[0] } : null);
  return {
    onUser(cb) { authMod.onAuthStateChanged(auth, (u) => cb(asUser(u))); },
    async signUp(username, password) {
      const cred = await authMod.createUserWithEmailAndPassword(auth, toEmail(username), password);
      await authMod.updateProfile(cred.user, { displayName: username });
      return asUser(cred.user);
    },
    async signIn(username, password) {
      const cred = await authMod.signInWithEmailAndPassword(auth, toEmail(username), password);
      return asUser(cred.user);
    },
    signOut() { return authMod.signOut(auth); },
    async changePassword(current, next) {
      const u = auth.currentUser;
      if (!u) throw { code: "auth/no-current-user" };
      await authMod.reauthenticateWithCredential(u, authMod.EmailAuthProvider.credential(u.email, current));
      await authMod.updatePassword(u, next);
    },
    async load(uid) {
      const snap = await fsMod.getDoc(fsMod.doc(db, "progress", uid));
      return snap.exists() ? snap.data() : null;
    },
    save(uid, payload) {
      return fsMod.setDoc(fsMod.doc(db, "progress", uid), { ...payload, updatedAt: fsMod.serverTimestamp() });
    },
  };
}

(async () => {
  let api = null;
  let error = null;
  try {
    if (window.CLOUD_MOCK) api = window.CLOUD_MOCK; // dùng khi chạy thử tự động
    else if (window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey) api = await connectFirebase(window.FIREBASE_CONFIG);
  } catch (e) {
    console.error("Không kết nối được Firebase:", e);
    error = String(e && e.message ? e.message : e);
  }
  window.Cloud = api ? Object.assign({ configured: true }, api) : { configured: false, error };
  emit("cloud-ready", window.Cloud);
  if (api) api.onUser((u) => emit("cloud-user", u));
})();
