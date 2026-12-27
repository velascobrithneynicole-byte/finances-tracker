import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBvBHVaZ4dQIX-pQsmA5VWrCzKfQHGITRk",
  authDomain: "finances-tracker-95753.firebaseapp.com",
  projectId: "finances-tracker-95753",
  storageBucket: "finances-tracker-95753.firebasestorage.app",
  messagingSenderId: "1030016303263",
  appId: "1:1030016303263:web:d4314cefc099a25197a2aa",
  measurementId: "G-CVGHG0HJK9"
};

// Initialize Firebase
export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
