import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCIldjbqxYEXni3BVAd-NNhyp5mLCowGIk",
  authDomain: "av-sandobx.firebaseapp.com",
  projectId: "av-sandobx",
  storageBucket: "av-sandobx.firebasestorage.app",
  messagingSenderId: "240244219759",
  appId: "1:240244219759:web:0168cec136d20f20e9529a"
};

export let FirestoreBridge;

try {
  const db = getFirestore(initializeApp(firebaseConfig));
  FirestoreBridge = { ready: true, projectId: firebaseConfig.projectId, db, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc };
} catch (err) {
  console.error('Firebase 初始化失敗：', err);
  FirestoreBridge = { ready: false, error: err };
}

window.FirestoreBridge = FirestoreBridge;
window.dispatchEvent(new CustomEvent('firestore-ready'));
