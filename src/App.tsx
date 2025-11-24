import React, { useState, useEffect, useRef } from 'react';
import { ChevronLeft, Upload, Calendar, ChevronDown, CheckCircle, X, Table, Download, Eye, FileText, Sparkles, Loader2, Shirt, PenTool, Eraser, AlertTriangle, Wifi, WifiOff } from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy, serverTimestamp } from 'firebase/firestore';

// --- Firebase Configuration ---
// Diesen Block später durch deine eigene Config ersetzen, wenn du die App hostest!
const firebaseConfig = JSON.parse(__firebase_config);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// --- Helper: Image Compression ---
const compressImage = (file) => {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target.result;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;
                
                // Max dimensions
                const MAX_WIDTH = 1024;
                const MAX_HEIGHT = 1024;

                if (width > height) {
                    if (width > MAX_WIDTH) {
                        height *= MAX_WIDTH / width;
                        width = MAX_WIDTH;
                    }
                } else {
                    if (height > MAX_HEIGHT) {
                        width *= MAX_HEIGHT / height;
                        height = MAX_HEIGHT;
                    }
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                
                // Compress to JPEG with 0.6 quality
                const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
                resolve(dataUrl);
            };
        };
    });
};

// --- Signature Component ---
const SignaturePad = ({ onEnd, className }) => {
  const canvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Set resolution for retina displays
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
  }, []);

  const getCoords = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const startDrawing = (e) => {
    if (e.cancelable) e.preventDefault();
    setIsDrawing(true);
    const ctx = canvasRef.current.getContext('2d');
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#000';
  };

  const draw = (e) => {
    if (!isDrawing) return;
    if (e.cancelable) e.preventDefault();
    const ctx = canvasRef.current.getContext('2d');
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endDrawing = (e) => {
    if (!isDrawing) return;
    if (e.cancelable) e.preventDefault();
    setIsDrawing(false);
    if (onEnd) onEnd(canvasRef.current.toDataURL());
  };
  
  const clear = () => {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (onEnd) onEnd(null);
  };

  return (
    <div className={`relative ${className}`}>
        <canvas
            ref={canvasRef}
            className="w-full h-40 border-2 border-slate-300 rounded-md bg-white touch-none cursor-crosshair"
            onMouseDown={startDrawing}
            onMouseMove={draw}
            onMouseUp={endDrawing}
            onMouseLeave={endDrawing}
            onTouchStart={startDrawing}
            onTouchMove={draw}
            onTouchEnd={endDrawing}
        />
        <button type="button" onClick={clear} className="absolute top-2 right-2 text-xs text-slate-400 flex items-center bg-slate-100 px-2 py-1 rounded hover:bg-slate-200">
            <Eraser size={12} className="mr-1"/> Löschen
        </button>
        <div className="absolute bottom-2 left-2 pointer-events-none text-[10px] text-slate-300">Hier unterschreiben</div>
    </div>
  );
};

export default function App() {
  // --- Global State ---
  const [user, setUser] = useState(null);
  const [currentView, setCurrentView] = useState('expenses'); 
  const [adminTab, setAdminTab] = useState('expenses');

  // --- Expenses State ---
  const [expenseForm, setExpenseForm] = useState({
    firstName: '', lastName: '', email: '', paymentMethod: 'paypal', 
    paypalAddress: '', iban: '', gameDate: new Date().toISOString().split('T')[0],
    gameType: 'Punktspiel', homeTeam: 'C-Jugend', league: 'Kreisliga',
    opponent: '', amount: '', receiptName: '', receiptBase64: null 
  });
  const [expenseSubmitted, setExpenseSubmitted] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  
  // --- Clothing State ---
  const [clothingForm, setClothingForm] = useState({
      playerName: '', parentName: '', signature: null, date: new Date().toISOString().split('T')[0]
  });
  const [clothingSubmitted, setClothingSubmitted] = useState(false);

  // --- Common UI State ---
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState(null); 
  
  // --- Data State ---
  const [expensesData, setExpensesData] = useState([]);
  const [clothingData, setClothingData] = useState([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  
  const [previewImage, setPreviewImage] = useState(null);
  const fileInputRef = useRef(null);

  // --- Auth & Init ---
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (error) {
        console.error("Auth Error:", error);
        setSubmissionError("Authentifizierungsfehler: " + error.message);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  // --- Data Fetching ---
  useEffect(() => {
    if (!user) return;
    setIsLoadingData(true);

    // WICHTIG: Die Pfade hier müssen zu DEINER Datenbankstruktur passen, wenn du sie live bringst
    // Nutze dann z.B. collection(db, 'referee_expenses') statt 'artifacts'/'appId'/...
    
    const qExpenses = query(collection(db, 'artifacts', appId, 'public', 'data', 'referee_expenses'));
    const unsubExpenses = onSnapshot(qExpenses, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      data.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setExpensesData(data);
      setIsLoadingData(false);
    }, (err) => console.error("Fetch Expenses Error", err));

    const qClothing = query(collection(db, 'artifacts', appId, 'public', 'data', 'clothing_confirmations'));
    const unsubClothing = onSnapshot(qClothing, (snapshot) => {
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        data.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setClothingData(data);
    }, (err) => console.error("Fetch Clothing Error", err));

    return () => { unsubExpenses(); unsubClothing(); };
  }, [user]);

  // --- Handlers ---
  const handleExpenseChange = (e) => setExpenseForm(prev => ({ ...prev, [e.target.name]: e.target.value }));
  const handleClothingChange = (e) => setClothingForm(prev => ({ ...prev, [e.target.name]: e.target.value }));
  
  const handleFileChange = async (e) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setIsCompressing(true);
      
      try {
          const compressedBase64 = await compressImage(file);
          setExpenseForm(prev => ({ 
              ...prev, 
              receiptName: file.name, 
              receiptBase64: compressedBase64 
          }));
      } catch (error) {
          console.error("Compression error:", error);
          alert("Fehler beim Verarbeiten des Bildes.");
      } finally {
          setIsCompressing(false);
      }
    }
  };

  const submitExpense = async (e) => {
    e.preventDefault();
    setSubmissionError(null);
    
    if (!user) {
        setSubmissionError("Keine Verbindung zum Server (Auth fehlt). Bitte Seite neu laden.");
        return;
    }
    if (isCompressing) {
        setSubmissionError("Bild wird noch verarbeitet, bitte kurz warten...");
        return;
    }
    
    setIsSubmitting(true);
    try {
      const cleanAmountStr = String(expenseForm.amount).replace(',', '.');
      const amountVal = parseFloat(cleanAmountStr);

      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'referee_expenses'), {
        ...expenseForm, 
        amount: isNaN(amountVal) ? 0 : amountVal, 
        createdAt: serverTimestamp(), 
        userId: user.uid
      });
      setExpenseSubmitted(true);
      window.scrollTo(0, 0);
    } catch (err) { 
        console.error("Submit Error:", err);
        setSubmissionError("Speichern fehlgeschlagen: " + err.message);
    } finally { 
        setIsSubmitting(false); 
    }
  };

  const submitClothing = async (e) => {
      e.preventDefault();
      setSubmissionError(null);

      if (!user) {
          setSubmissionError("Keine Verbindung. Bitte warten oder neu laden.");
          return;
      }
      if (!clothingForm.signature) {
          setSubmissionError("Bitte unterschreiben Sie das Formular.");
          return;
      }
      
      setIsSubmitting(true);
      try {
          await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'clothing_confirmations'), {
              ...clothingForm, createdAt: serverTimestamp(), userId: user.uid
          });
          setClothingSubmitted(true);
          window.scrollTo(0, 0);
      } catch (err) { 
          console.error("Submit Error:", err);
          setSubmissionError("Fehler: " + err.message);
      } finally { 
          setIsSubmitting(false); 
      }
  };

  const resetForms = () => {
      setExpenseSubmitted(false);
      setClothingSubmitted(false);
      setSubmissionError(null);
      setExpenseForm({
        firstName: '', lastName: '', email: '', paymentMethod: 'paypal', 
        paypalAddress: '', iban: '', gameDate: new Date().toISOString().split('T')[0],
        gameType: 'Punktspiel', homeTeam: 'C-Jugend', league: 'Kreisliga',
        opponent: '', amount: '', receiptName: '', receiptBase64: null 
      });
      setClothingForm({
          playerName: '', parentName: '', signature: null, date: new Date().toISOString().split('T')[0]
      });
  };

  // --- Views ---

  const renderExpensesView = () => {
    if (expenseSubmitted) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center p-8 text-center animate-in fade-in zoom-in duration-300">
                <CheckCircle size={64} className="text-green-500 mb-4" />
                <h2 className="text-2xl font-bold text-slate-800 mb-2">Gespeichert!</h2>
                <p className="text-slate-600 mb-6">Abrechnung erfolgreich eingereicht.</p>
                <button onClick={resetForms} className="w-full bg-blue-900 text-white py-3 rounded-md">Neue Abrechnung</button>
            </div>
        );
    }
    return (
        <form onSubmit={submitExpense}>
            <div className="p-6">
                <h3 className="text-lg font-semibold text-slate-700 mb-4">Angaben zum Einreicher</h3>
                <div className="grid grid-cols-2 gap-3 mb-4">
                    <input type="text" name="firstName" placeholder="Vorname" required value={expenseForm.firstName} onChange={handleExpenseChange} className="p-3 border rounded-md w-full" />
                    <input type="text" name="lastName" placeholder="Nachname" required value={expenseForm.lastName} onChange={handleExpenseChange} className="p-3 border rounded-md w-full" />
                </div>
                <input type="email" name="email" placeholder="E-Mail Adresse" value={expenseForm.email} onChange={handleExpenseChange} className="w-full p-3 border rounded-md mb-4" />
                
                <div className="mb-4">
                    <label className="block mb-2 text-sm font-medium">Erstattung via:</label>
                    <div className="flex gap-4">
                        <label className="flex items-center"><input type="radio" name="paymentMethod" value="paypal" checked={expenseForm.paymentMethod === 'paypal'} onChange={handleExpenseChange} className="mr-2"/> PayPal</label>
                        <label className="flex items-center"><input type="radio" name="paymentMethod" value="bank" checked={expenseForm.paymentMethod === 'bank'} onChange={handleExpenseChange} className="mr-2"/> Bank</label>
                    </div>
                </div>
                {expenseForm.paymentMethod === 'paypal' ? 
                    <input type="email" name="paypalAddress" placeholder="PayPal Adresse" value={expenseForm.paypalAddress} onChange={handleExpenseChange} className="w-full p-3 border rounded-md mb-4" /> :
                    <input type="text" name="iban" placeholder="IBAN" value={expenseForm.iban} onChange={handleExpenseChange} className="w-full p-3 border rounded-md mb-4" />
                }
            </div>
            <hr className="border-slate-100" />
            <div className="p-6">
                <h3 className="text-lg font-semibold text-slate-700 mb-4">Spielinformationen</h3>
                <input type="date" name="gameDate" value={expenseForm.gameDate} onChange={handleExpenseChange} className="w-full p-3 border rounded-md mb-4 bg-white" />
                <div className="grid grid-cols-2 gap-3 mb-4">
                    <select name="gameType" value={expenseForm.gameType} onChange={handleExpenseChange} className="p-3 border rounded-md w-full bg-white"><option>Punktspiel</option><option>Pokalspiel</option><option>Turnier</option></select>
                    <select name="league" value={expenseForm.league} onChange={handleExpenseChange} className="p-3 border rounded-md w-full bg-white"><option>Kreisklasse</option><option>Kreisliga</option><option>Bezirksliga</option><option>Landesliga</option></select>
                </div>
                <div className="grid grid-cols-2 gap-3 mb-4">
                    <select name="homeTeam" value={expenseForm.homeTeam} onChange={handleExpenseChange} className="p-3 border rounded-md w-full bg-white"><option>C-Jugend</option><option>B-Jugend</option><option>A-Jugend</option></select>
                    <input type="text" name="opponent" placeholder="Gegner" required value={expenseForm.opponent} onChange={handleExpenseChange} className="p-3 border rounded-md w-full" />
                </div>
            </div>
            <hr className="border-slate-100" />
            <div className="p-6">
                <div className="mb-4">
                     <div className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer ${expenseForm.receiptName ? 'border-green-500 bg-green-50' : 'border-slate-300'}`} onClick={() => fileInputRef.current.click()}>
                        <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
                        
                        {isCompressing ? (
                             <div className="text-blue-600 font-medium flex flex-col items-center">
                                 <Loader2 className="animate-spin mb-1"/> 
                                 <span>Verarbeite Bild...</span>
                             </div>
                        ) : expenseForm.receiptName ? (
                            <div className="text-green-700 font-medium flex flex-col items-center">
                                <CheckCircle className="mb-1"/> 
                                <span className="text-sm truncate max-w-full px-2">{expenseForm.receiptName}</span>
                            </div>
                        ) : (
                            <div className="text-slate-500 flex flex-col items-center">
                                <Upload className="mb-2"/> 
                                <span>Quittung hochladen</span>
                            </div>
                        )}
                     </div>
                </div>
                <div className="relative mb-6">
                    <input type="number" step="0.01" name="amount" required value={expenseForm.amount} onChange={handleExpenseChange} placeholder="Betrag (0.00)" className="w-full p-3 border-2 border-blue-100 focus:border-blue-500 rounded-md text-lg font-bold" />
                    <span className="absolute right-4 top-4 text-slate-400">€</span>
                </div>
                
                {/* Visual Feedback Section */}
                {submissionError && (
                    <div className="mb-4 p-3 bg-red-50 text-red-600 border border-red-200 rounded-md text-sm flex items-start">
                        <AlertTriangle className="mr-2 flex-shrink-0" size={18} />
                        <span>{submissionError}</span>
                    </div>
                )}
                
                <button 
                    type="submit" 
                    disabled={isSubmitting || !user || isCompressing} 
                    className={`w-full py-3 rounded-md font-bold text-lg transition-colors shadow-sm flex items-center justify-center gap-2
                        ${(!user || isCompressing) ? 'bg-slate-300 text-slate-500 cursor-not-allowed' : 'bg-green-600 text-white hover:bg-green-700'}
                    `}
                >
                    {!user ? <><WifiOff size={18}/> Verbinde...</> : 
                     isCompressing ? <><Loader2 className="animate-spin" size={20}/> Bild laden...</> :
                     isSubmitting ? <><Loader2 className="animate-spin" size={20}/> Sende...</> : 
                     'Einreichen'}
                </button>
            </div>
        </form>
    );
  };

  const renderClothingView = () => {
      if (clothingSubmitted) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center p-8 text-center animate-in fade-in zoom-in duration-300">
                <CheckCircle size={64} className="text-green-500 mb-4" />
                <h2 className="text-2xl font-bold text-slate-800 mb-2">Bestätigt!</h2>
                <p className="text-slate-600 mb-6">Erfolgreich protokolliert.</p>
                <button onClick={resetForms} className="w-full bg-blue-900 text-white py-3 rounded-md">Zurück</button>
            </div>
        );
      }
      return (
        <form onSubmit={submitClothing}>
            <div className="p-4 bg-yellow-50 border-b border-yellow-100 text-xs text-yellow-800 leading-relaxed">
                Hiermit bestätige ich, das ich folgende unten aufgeführter Trainings und Spielbekleidungsgegenstände für eine Leasinggebühr von 65 € für die Saison 2025/2026 erhalten habe. Des weiteren bestätige ich, das ich Kleidung zum Ende der Saison 2025/2026 (Juni 2026) sauber und intakt an den SSV Vorsfelde zurückzugeben habe.
            </div>

            <div className="p-6 space-y-6">
                <div>
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-3">Erhaltene Ausrüstung</h3>
                    
                    {/* Präsentation */}
                    <div className="border border-slate-200 rounded-lg p-3 mb-3 bg-white shadow-sm">
                        <div className="flex justify-between items-center mb-2 border-b border-slate-100 pb-2">
                            <span className="font-semibold text-slate-700">Präsentation</span>
                            <span className="text-xs bg-slate-100 px-2 py-1 rounded text-slate-500">Wert ca. 91€</span>
                        </div>
                        <div className="flex gap-4 items-center justify-center py-2">
                             <div className="flex flex-col items-center">
                                 <div className="w-12 h-12 bg-slate-900 rounded-md flex items-center justify-center text-white mb-1"><Shirt size={24}/></div>
                                 <span className="text-[10px] text-slate-500">T-Shirt Schwarz</span>
                             </div>
                             <span className="text-slate-300 font-bold">+</span>
                             <div className="flex flex-col items-center">
                                 <div className="w-12 h-12 bg-gray-400 rounded-md flex items-center justify-center text-white mb-1"><div className="w-6 h-6 border-2 border-white rounded-t-full mt-2"></div></div>
                                 <span className="text-[10px] text-slate-500">Hoodie Grau</span>
                             </div>
                        </div>
                    </div>

                    {/* Set 1 */}
                    <div className="border border-slate-200 rounded-lg p-3 mb-3 bg-white shadow-sm">
                        <div className="flex justify-between items-center mb-2 border-b border-slate-100 pb-2">
                            <span className="font-semibold text-slate-700">Trainings-Set 1</span>
                            <span className="text-xs bg-slate-100 px-2 py-1 rounded text-slate-500">Wert ca. 80€</span>
                        </div>
                        <div className="flex gap-2 items-center justify-around py-2">
                             <div className="flex flex-col items-center">
                                 <div className="w-10 h-10 bg-slate-900 rounded flex items-center justify-center text-white mb-1"><Shirt size={18}/></div>
                                 <span className="text-[10px] text-slate-500">Shirt</span>
                             </div>
                             <div className="flex flex-col items-center">
                                 <div className="w-10 h-10 bg-slate-900 rounded flex items-center justify-center text-white mb-1"><Shirt size={18} className="rotate-90"/></div>
                                 <span className="text-[10px] text-slate-500">Long</span>
                             </div>
                             <div className="flex flex-col items-center">
                                 <div className="w-10 h-10 bg-slate-900 rounded flex items-center justify-center text-white mb-1"><div className="w-4 h-5 border-2 border-white mb-1"></div></div>
                                 <span className="text-[10px] text-slate-500">Shorts</span>
                             </div>
                        </div>
                    </div>

                    {/* Set 2 */}
                    <div className="border border-slate-200 rounded-lg p-3 bg-white shadow-sm">
                        <div className="flex justify-between items-center mb-2 border-b border-slate-100 pb-2">
                            <span className="font-semibold text-slate-700">Trainings-Set 2</span>
                            <span className="text-xs bg-slate-100 px-2 py-1 rounded text-slate-500">Wert ca. 60€</span>
                        </div>
                        <div className="flex gap-4 items-center justify-center py-2">
                             <div className="flex flex-col items-center">
                                 <div className="w-12 h-12 bg-green-500 rounded-md flex items-center justify-center text-white mb-1"><Shirt size={24}/></div>
                                 <span className="text-[10px] text-slate-500">Shirt Grün</span>
                             </div>
                             <div className="flex flex-col items-center">
                                 <div className="w-12 h-12 bg-green-500 rounded-md flex items-center justify-center text-white mb-1"><Shirt size={24} className="rotate-90"/></div>
                                 <span className="text-[10px] text-slate-500">Long Grün</span>
                             </div>
                        </div>
                    </div>
                </div>

                <div className="space-y-4 pt-4 border-t border-slate-100">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Name des Spielers</label>
                        <input type="text" name="playerName" required value={clothingForm.playerName} onChange={handleClothingChange} className="w-full p-3 border rounded-md" placeholder="Vorname Nachname" />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Name Erziehungsberechtigter</label>
                        <input type="text" name="parentName" required value={clothingForm.parentName} onChange={handleClothingChange} className="w-full p-3 border rounded-md" placeholder="Vorname Nachname" />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1 flex justify-between">
                            <span>Unterschrift</span>
                            <span className="text-xs text-slate-400 font-normal">Bitte im Kasten zeichnen</span>
                        </label>
                        <SignaturePad className="w-full" onEnd={(base64) => setClothingForm(prev => ({ ...prev, signature: base64 }))} />
                    </div>
                </div>

                {submissionError && (
                    <div className="mb-4 p-3 bg-red-50 text-red-600 border border-red-200 rounded-md text-sm flex items-start">
                        <AlertTriangle className="mr-2 flex-shrink-0" size={18} />
                        <span>{submissionError}</span>
                    </div>
                )}

                <button 
                    type="submit" 
                    disabled={isSubmitting || !user} 
                    className={`w-full py-3 rounded-md font-bold text-lg transition-colors shadow-sm flex items-center justify-center gap-2 mt-4
                        ${!user ? 'bg-slate-300 text-slate-500 cursor-not-allowed' : 'bg-blue-900 text-white hover:bg-blue-800'}
                    `}
                >
                    {!user ? <><WifiOff size={18}/> Verbinde...</> : 
                     isSubmitting ? <><Loader2 className="animate-spin" size={20}/> Speichere...</> : 
                     'Bestätigen & Unterschreiben'}
                </button>
            </div>
        </form>
      );
  };

  const renderAdminView = () => (
      <div className="flex flex-col h-full">
          <div className="p-4 border-b border-slate-200 flex gap-2 overflow-x-auto">
              <button onClick={() => setAdminTab('expenses')} className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap ${adminTab === 'expenses' ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600'}`}>Schiedsrichter</button>
              <button onClick={() => setAdminTab('clothing')} className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap ${adminTab === 'clothing' ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600'}`}>Ausrüstung</button>
          </div>
          <div className="flex-1 overflow-auto p-4 bg-slate-50 relative">
              {isLoadingData && (
                 <div className="flex flex-col items-center justify-center p-12 text-slate-400">
                    <Loader2 className="animate-spin mb-2" size={32}/>
                    <span>Lade Datenbank...</span>
                 </div>
              )}
              
              {!isLoadingData && adminTab === 'expenses' && (
                  <div className="bg-white rounded shadow-sm overflow-hidden">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 border-b"><tr><th className="p-3">Datum</th><th className="p-3">Name</th><th className="p-3">Betrag</th><th className="p-3">Beleg</th></tr></thead>
                        <tbody>
                            {expensesData.length === 0 && <tr><td colSpan="4" className="p-8 text-center text-slate-400">Keine Einträge gefunden</td></tr>}
                            {expensesData.map(e => (
                                <tr key={e.id} className="border-b last:border-0 hover:bg-slate-50">
                                    <td className="p-3 whitespace-nowrap text-xs">{e.gameDate}</td>
                                    <td className="p-3 font-medium">{e.lastName}</td>
                                    <td className="p-3">{e.amount ? parseFloat(e.amount).toFixed(2) : "0.00"}€</td>
                                    <td className="p-3 text-center">{e.receiptBase64 && <button onClick={() => setPreviewImage(e.receiptBase64)}><Eye size={16} className="text-blue-500"/></button>}</td>
                                </tr>
                            ))}
                        </tbody>
                      </table>
                      <div className="p-2 text-[10px] text-slate-300 text-right">Einträge: {expensesData.length}</div>
                  </div>
              )}

              {!isLoadingData && adminTab === 'clothing' && (
                  <div className="bg-white rounded shadow-sm overflow-hidden">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 border-b"><tr><th className="p-3">Datum</th><th className="p-3">Spieler</th><th className="p-3">Elternteil</th><th className="p-3">Unterschrift</th></tr></thead>
                        <tbody>
                            {clothingData.length === 0 && <tr><td colSpan="4" className="p-8 text-center text-slate-400">Keine Einträge gefunden</td></tr>}
                            {clothingData.map(c => (
                                <tr key={c.id} className="border-b last:border-0 hover:bg-slate-50">
                                    <td className="p-3 whitespace-nowrap text-xs">{c.date}</td>
                                    <td className="p-3 font-medium">{c.playerName}</td>
                                    <td className="p-3 text-slate-500">{c.parentName}</td>
                                    <td className="p-3 text-center">{c.signature && <button onClick={() => setPreviewImage(c.signature)}><PenTool size={16} className="text-purple-500"/></button>}</td>
                                </tr>
                            ))}
                        </tbody>
                      </table>
                      <div className="p-2 text-[10px] text-slate-300 text-right">Einträge: {clothingData.length}</div>
                  </div>
              )}
          </div>
      </div>
  );

  const Header = ({ title }) => (
    <div className="bg-white p-4 flex items-center shadow-sm sticky top-0 z-10">
        <div className="w-8">
            {currentView === 'admin' && <button onClick={() => setCurrentView('expenses')}><ChevronLeft /></button>}
        </div>
        <h1 className="text-lg font-semibold text-blue-900 flex-1 text-center truncate px-2">{title}</h1>
        <div className="w-8 h-8 bg-slate-100 rounded-full flex items-center justify-center">
           {user ? <Wifi size={16} className="text-green-500"/> : <WifiOff size={16} className="text-slate-300"/>}
        </div>
    </div>
  );

  const BottomNav = () => (
    <div className="bg-white border-t border-slate-200 p-2 flex justify-around text-xs text-slate-400 font-medium sticky bottom-0 z-20 pb-safe">
        <div className={`flex flex-col items-center cursor-pointer p-2 rounded-md transition-colors ${currentView === 'expenses' ? 'text-blue-900 bg-blue-50' : 'hover:text-slate-600'}`} onClick={() => setCurrentView('expenses')}>
            <div className="mb-1"><FileText size={20} strokeWidth={currentView === 'expenses' ? 2.5 : 2} /></div>
            <span>Abrechnung</span>
        </div>
        <div className={`flex flex-col items-center cursor-pointer p-2 rounded-md transition-colors ${currentView === 'clothing' ? 'text-blue-900 bg-blue-50' : 'hover:text-slate-600'}`} onClick={() => setCurrentView('clothing')}>
            <div className="mb-1"><Shirt size={20} strokeWidth={currentView === 'clothing' ? 2.5 : 2} /></div>
            <span>Ausrüstung</span>
        </div>
        <div className={`flex flex-col items-center cursor-pointer p-2 rounded-md transition-colors ${currentView === 'admin' ? 'text-blue-900 bg-blue-50' : 'text-slate-400 hover:text-blue-600'}`} onClick={() => setCurrentView('admin')}>
            <div className="mb-1"><Table size={20} strokeWidth={currentView === 'admin' ? 2.5 : 2} /></div>
            <span>SSV intern</span>
        </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-100 pb-20 font-sans text-slate-800 flex flex-col max-w-lg mx-auto shadow-2xl overflow-hidden sm:rounded-xl sm:my-8 sm:h-[800px] h-screen">
      
      {/* Image Modal */}
      {previewImage && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4 backdrop-blur-sm" onClick={() => setPreviewImage(null)}>
            <div className="relative max-w-full max-h-full">
                <button className="absolute -top-10 right-0 text-white"><X /></button>
                <img src={previewImage} className="max-w-full max-h-[80vh] rounded bg-white" alt="Preview"/>
            </div>
        </div>
      )}

      {/* Dynamic Header */}
      <Header title={currentView === 'expenses' ? 'Schiedsrichterkosten' : currentView === 'clothing' ? 'Ausrüstung U14' : 'Admin Bereich'} />

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto bg-white">
          {currentView !== 'admin' && !expenseSubmitted && !clothingSubmitted && (
             <div className="p-6 flex flex-col items-center justify-center border-b border-slate-100">
                <div className="w-20 h-20 mb-3 relative">
                <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-md">
                    <path d="M50 0 L100 50 L50 100 L0 50 Z" fill="black" />
                    <path d="M50 10 L90 50 L50 90 L10 50 Z" fill="#4a8c70" />
                    <text x="50" y="55" fontFamily="Arial" fontSize="22" fill="black" textAnchor="middle" fontWeight="bold">SSV</text>
                    <text x="28" y="38" fontFamily="Arial" fontSize="8" fill="white" textAnchor="middle" transform="rotate(-45 28,38)">SV</text>
                    <text x="72" y="38" fontFamily="Arial" fontSize="8" fill="white" textAnchor="middle" transform="rotate(-45 72,38)">V</text>
                </svg>
                </div>
                <h2 className="text-xl font-bold text-slate-800 text-center leading-tight whitespace-pre-line">
                   {currentView === 'expenses' ? "Erstattung von\nSchiedsrichterkosten" : "Bestätigung\nTrainingsbekleidung"}
                </h2>
             </div>
          )}
          
          {currentView === 'expenses' && renderExpensesView()}
          {currentView === 'clothing' && renderClothingView()}
          {currentView === 'admin' && renderAdminView()}
      </div>

      <BottomNav />
    </div>
  );
}

