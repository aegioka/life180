import { firebaseConfig } from './firebase-config.js';

export const cloudConfigured = Boolean(firebaseConfig?.apiKey && firebaseConfig?.projectId
  && firebaseConfig?.authDomain && firebaseConfig?.appId);

export async function connectCloud(onUser, onProgress, onError) {
  const version = '12.6.0';
  const cdn = 'https://www.gstatic.com/firebasejs/' + version + '/firebase-';
  const [{ initializeApp }, authSdk, dbSdk] = await Promise.all([
    import(cdn + 'app.js'), import(cdn + 'auth.js'), import(cdn + 'firestore.js'),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = authSdk.getAuth(app);
  const db = dbSdk.initializeFirestore(app, {
    localCache: dbSdk.persistentLocalCache({ tabManager: dbSdk.persistentMultipleTabManager() }),
  });
  let stopListening;
  authSdk.onAuthStateChanged(auth, user => {
    stopListening?.();
    onUser(user);
    if (user) {
      stopListening = dbSdk.onSnapshot(progressDoc(user), { includeMetadataChanges: true }, snapshot => {
        if (!snapshot.exists() && snapshot.metadata.fromCache) return;
        onProgress(user.uid, snapshot.data(), snapshot.metadata);
      }, onError);
    }
  }, onError);

  function progressDoc(user) {
    return dbSdk.doc(db, 'life180Progress', user.uid);
  }

  return {
    signIn: () => authSdk.signInWithPopup(auth, new authSdk.GoogleAuthProvider()),
    signOut: () => authSdk.signOut(auth),
    save(uid, patch) {
      if (auth.currentUser?.uid !== uid) return Promise.reject(new Error('Account changed'));
      // Merge individual checkbox fields so devices can finish different days independently.
      return dbSdk.setDoc(progressDoc(auth.currentUser), patch, { merge: true });
    },
  };
}

