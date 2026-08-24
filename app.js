// Firebase Web SDK via browser modules.
// Incolla qui la configurazione che trovi in:
// Firebase Console → Project settings → Your apps → Web app → SDK setup and configuration.

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBM9NuzY6UQi09O3V_v8UI3Dwf62hDixVg",
  authDomain: "vieni-a-trovarmi.firebaseapp.com",
  projectId: "vieni-a-trovarmi",
  storageBucket: "vieni-a-trovarmi.firebasestorage.app",
  messagingSenderId: "577226097510",
  appId: "1:577226097510:web:d77cd53814fad558e2fea7"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const visitsRef = collection(db, "visits");

// ---------- DOM ----------

const calendarGrid = document.querySelector("#calendarGrid");
const monthLabel = document.querySelector("#monthLabel");
const prevMonthButton = document.querySelector("#prevMonth");
const nextMonthButton = document.querySelector("#nextMonth");
const todayButton = document.querySelector("#todayButton");
const selectionHint = document.querySelector("#selectionHint");

const visitModal = document.querySelector("#visitModal");
const visitForm = document.querySelector("#visitForm");
const openVisitModalButton = document.querySelector("#openVisitModal");
const closeModalButton = document.querySelector("#closeModal");
const cancelModalButton = document.querySelector("#cancelModal");
const submitVisitButton = document.querySelector("#submitVisit");

const visitorNameInput = document.querySelector("#visitorName");
const startDateInput = document.querySelector("#startDate");
const endDateInput = document.querySelector("#endDate");
const formError = document.querySelector("#formError");

const upcomingList = document.querySelector("#upcomingList");
const visitCount = document.querySelector("#visitCount");
const toast = document.querySelector("#toast");

// ---------- Stato ----------

const today = stripTime(new Date());

let visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let visits = [];
let selectionStart = null;
let selectionEnd = null;
let toastTimer = null;

// ---------- Firestore ----------

// Aggiornamento live: quando qualcuno aggiunge una visita, tutti i calendari aperti
// si aggiornano automaticamente.
const visitsQuery = query(visitsRef, orderBy("startDate", "asc"));

onSnapshot(
  visitsQuery,
  (snapshot) => {
    visits = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data()
    }));

    renderCalendar();
    renderUpcomingVisits();
  },
  (error) => {
    console.error("Errore Firestore:", error);
    showToast("Impossibile caricare le visite.");
  }
);

// ---------- Calendario ----------

function renderCalendar() {
  calendarGrid.innerHTML = "";

  monthLabel.textContent = new Intl.DateTimeFormat("it-IT", {
    month: "long",
    year: "numeric"
  }).format(visibleMonth);

  const firstDay = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth(),
    1
  );

  // JS: domenica = 0. Ci serve lunedì = 0.
  const mondayBasedOffset = (firstDay.getDay() + 6) % 7;

  const gridStart = addDays(firstDay, -mondayBasedOffset);

  // Mostriamo sempre 6 settimane: layout stabile da un mese all'altro.
  for (let i = 0; i < 42; i += 1) {
    const date = addDays(gridStart, i);
    const dateKey = toDateKey(date);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "day-cell";
    button.dataset.date = dateKey;
    button.setAttribute(
      "aria-label",
      new Intl.DateTimeFormat("it-IT", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      }).format(date)
    );

    if (date.getMonth() !== visibleMonth.getMonth()) {
      button.classList.add("outside");
    }

    if (sameDay(date, today)) {
      button.classList.add("today");
    }

    if (isInsideSelection(date)) {
      button.classList.add("selected");
    }

    if (
      (selectionStart && sameDay(date, selectionStart)) ||
      (selectionEnd && sameDay(date, selectionEnd))
    ) {
      button.classList.add("selection-edge");
    }

    const dayNumber = document.createElement("span");
    dayNumber.className = "day-number";
    dayNumber.textContent = String(date.getDate());

    const eventsContainer = document.createElement("span");
    eventsContainer.className = "events";

    const dateVisits = visits.filter((visit) =>
      visitCoversDate(visit, dateKey)
    );

    dateVisits.slice(0, 3).forEach((visit) => {
      const chip = document.createElement("span");
      chip.className = `event-chip ${visit.ticketsBought ? "bought" : "pending"}`;
      chip.textContent = `${visit.ticketsBought ? "✈" : "◷"} ${visit.name}`;
      chip.title = `${visit.name} · ${
        visit.ticketsBought ? "biglietti presi" : "biglietti da comprare"
      }`;
      eventsContainer.appendChild(chip);
    });

    if (dateVisits.length > 3) {
      const more = document.createElement("span");
      more.className = "more-events";
      more.textContent = `+${dateVisits.length - 3} altre`;
      eventsContainer.appendChild(more);
    }

    button.append(dayNumber, eventsContainer);
    button.addEventListener("click", () => handleDateSelection(date));

    calendarGrid.appendChild(button);
  }

  updateSelectionHint();
}

function handleDateSelection(date) {
  const clicked = stripTime(date);

  if (!selectionStart || selectionEnd) {
    selectionStart = clicked;
    selectionEnd = null;
    renderCalendar();
    return;
  }

  selectionEnd = clicked;

  if (selectionEnd < selectionStart) {
    [selectionStart, selectionEnd] = [selectionEnd, selectionStart];
  }

  startDateInput.value = toDateKey(selectionStart);
  endDateInput.value = toDateKey(selectionEnd);

  renderCalendar();
  openModal();
}

function updateSelectionHint() {
  if (!selectionStart) {
    selectionHint.classList.remove("active");
    selectionHint.textContent = "Clicca sul giorno di arrivo.";
    return;
  }

  if (selectionStart && !selectionEnd) {
    selectionHint.classList.add("active");
    selectionHint.textContent = `Arrivo: ${formatShortDate(
      selectionStart
    )}. Ora clicca sul giorno di partenza.`;
    return;
  }

  selectionHint.classList.remove("active");
}

function isInsideSelection(date) {
  if (!selectionStart) return false;
  if (!selectionEnd) return sameDay(date, selectionStart);
  return date >= selectionStart && date <= selectionEnd;
}

function visitCoversDate(visit, dateKey) {
  return dateKey >= visit.startDate && dateKey <= visit.endDate;
}

// ---------- Form / modale ----------

openVisitModalButton.addEventListener("click", () => {
  clearSelection();
  startDateInput.value = "";
  endDateInput.value = "";
  openModal();
});

closeModalButton.addEventListener("click", closeModal);
cancelModalButton.addEventListener("click", closeModal);

visitModal.addEventListener("click", (event) => {
  if (event.target === visitModal) {
    closeModal();
  }
});

startDateInput.addEventListener("change", syncSelectionFromInputs);
endDateInput.addEventListener("change", syncSelectionFromInputs);

function openModal() {
  formError.textContent = "";

  if (!visitModal.open) {
    visitModal.showModal();
  }

  window.setTimeout(() => visitorNameInput.focus(), 0);
}

function closeModal() {
  if (visitModal.open) {
    visitModal.close();
  }
}

function syncSelectionFromInputs() {
  const start = parseDateKey(startDateInput.value);
  const end = parseDateKey(endDateInput.value);

  selectionStart = start;
  selectionEnd = end;

  if (start && end && end < start) {
    formError.textContent = "La partenza non può essere prima dell'arrivo.";
  } else {
    formError.textContent = "";
  }

  renderCalendar();
}

visitForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  formError.textContent = "";

  const name = visitorNameInput.value.trim();
  const startDate = startDateInput.value;
  const endDate = endDateInput.value;
  const ticketValue = new FormData(visitForm).get("tickets");

  if (!name) {
    formError.textContent = "Inserisci il tuo nome.";
    return;
  }

  if (!startDate || !endDate) {
    formError.textContent = "Inserisci arrivo e partenza.";
    return;
  }

  if (endDate < startDate) {
    formError.textContent = "La partenza non può essere prima dell'arrivo.";
    return;
  }

  // Limite prudenziale: evita inserimenti assurdi/accidentali.
  const duration = daysBetween(startDate, endDate);
  if (duration > 90) {
    formError.textContent = "La visita non può durare più di 90 giorni.";
    return;
  }

  submitVisitButton.disabled = true;
  submitVisitButton.textContent = "Salvataggio…";

  try {
    await addDoc(visitsRef, {
      name,
      startDate,
      endDate,
      ticketsBought: ticketValue === "bought",
      createdAt: serverTimestamp()
    });

    visitForm.reset();
    clearSelection();
    closeModal();
    showToast("Visita aggiunta ✓");
  } catch (error) {
    console.error("Errore durante il salvataggio:", error);
    formError.textContent =
      "Non riesco a salvare la visita. Controlla Firebase e riprova.";
  } finally {
    submitVisitButton.disabled = false;
    submitVisitButton.textContent = "Aggiungi visita";
  }
});

// ---------- Lista prossime visite ----------

function renderUpcomingVisits() {
  const todayKey = toDateKey(today);

  const upcoming = visits
    .filter((visit) => visit.endDate >= todayKey)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  visitCount.textContent = String(upcoming.length);

  if (!upcoming.length) {
    upcomingList.innerHTML =
      '<p class="empty-state">Nessuna visita ancora. Sarai il primo?</p>';
    return;
  }

  upcomingList.innerHTML = "";

  upcoming.forEach((visit) => {
    const row = document.createElement("article");
    row.className = "visit-row";

    const main = document.createElement("div");

    const name = document.createElement("p");
    name.className = "visit-name";
    name.textContent = visit.name;

    const dates = document.createElement("p");
    dates.className = "visit-dates";
    dates.textContent = formatVisitRange(visit.startDate, visit.endDate);

    const status = document.createElement("span");
    status.className = `status-pill ${
      visit.ticketsBought ? "bought" : "pending"
    }`;
    status.textContent = visit.ticketsBought
      ? "✈ Biglietti presi"
      : "◷ Da comprare";

    const jump = document.createElement("button");
    jump.type = "button";
    jump.className = "ghost-button";
    jump.textContent = "Vedi";
    jump.addEventListener("click", () => {
      const date = parseDateKey(visit.startDate);
      visibleMonth = new Date(date.getFullYear(), date.getMonth(), 1);
      renderCalendar();
      document
        .querySelector(".calendar-card")
        .scrollIntoView({ behavior: "smooth", block: "start" });
    });

    main.append(name, dates);
    row.append(main, status, jump);
    upcomingList.appendChild(row);
  });
}

// ---------- Navigazione ----------

prevMonthButton.addEventListener("click", () => {
  visibleMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() - 1,
    1
  );
  renderCalendar();
});

nextMonthButton.addEventListener("click", () => {
  visibleMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() + 1,
    1
  );
  renderCalendar();
});

todayButton.addEventListener("click", () => {
  visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  renderCalendar();
});

// ---------- Utility ----------

function clearSelection() {
  selectionStart = null;
  selectionEnd = null;
  renderCalendar();
}

function stripTime(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, amount) {
  const result = new Date(date);
  result.setDate(result.getDate() + amount);
  return stripTime(result);
}

function sameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function toDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(value) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatShortDate(date) {
  return new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "short"
  }).format(date);
}

function formatVisitRange(startDate, endDate) {
  const start = parseDateKey(startDate);
  const end = parseDateKey(endDate);

  const startText = new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "short"
  }).format(start);

  const endText = new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(end);

  return `${startText} → ${endText}`;
}

function daysBetween(startDate, endDate) {
  const start = parseDateKey(startDate);
  const end = parseDateKey(endDate);
  return Math.round((end - start) / 86_400_000);
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("visible");

  toastTimer = window.setTimeout(() => {
    toast.classList.remove("visible");
  }, 2600);
}

// Render immediato, anche prima della risposta di Firestore.
renderCalendar();
renderUpcomingVisits();
