export const environment = {
  production: false,
  firebase: {
    projectId: 'bgd-cash',
    appId: '1:1084576969398:web:ebcd73136c975e22e66c17',
    storageBucket: 'bgd-cash.firebasestorage.app',
    apiKey: 'AIzaSyBd9HE4WRjAt9mLW6zojFpezUrx1v57cb0',
    authDomain: 'bgd-cash.firebaseapp.com',
    messagingSenderId: '1084576969398',
    measurementId: 'G-RN8P7GQZ1V',
  },
  singleAccount: {
    // Opcional: preencha com seu e-mail ou UID único do Firebase Auth para travar no cliente também.
    // Quando vazios, qualquer conta criada manualmente no Firebase Console (com signup público desativado) pode entrar.
    allowedEmail: '',
    allowedUid: '',
  },
};
