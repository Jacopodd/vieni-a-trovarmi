// Firebase Web SDK via browser modules.
// ------------------------------------------------------------
// VIENI A TROVARMI - app.js
//
// Regola posti letto:
// - una visita "in programma" (biglietti NON acquistati) può sempre essere inserita;
// - una visita "confermata" (biglietti acquistati) occupa 1 posto letto;
// - massimo 2 visite confermate nello stesso giorno;
// - se anche UN SOLO giorno dell'intervallo è già a 2/2, la visita
//   non può essere salvata come confermata;
// - il salvataggio confermato usa una Firestore transaction per evitare
//   che due persone prendano contemporaneamente lo stesso ultimo posto.
// ------------------------------------------------------------

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";

import {
  getFirestore,
  collection,
  addDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ------------------------------------------------------------
// FIREBASE
// ------------------------------------------------------------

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


// ------------------------------------------------------------
// CONFIGURAZIONE
// ------------------------------------------------------------

const MAX_CONFIRMED_PER_DAY = 2;
const MAX_VISIT_DAYS = 90;

const CAPACITY_MESSAGE =
  "Attenzione, i posti letto massimi sono 2 e sono già stati prenotati per almeno una delle date selezionate.";

const CAPACITY_SUBMESSAGE =
  "Puoi comunque inserire la visita come “In programma”, ma non come “Biglietti già acquistati”.";


// ------------------------------------------------------------
// DOM
// ------------------------------------------------------------

const calendarGrid = document.querySelector("#calendarGrid");
const monthLabel = document.querySelector("#monthLabel");

const prevMonthButton = document.querySelector("#prevMonth");
const nextMonthButton = document.querySelector("#nextMonth");
const todayButton = document.querySelector("#todayButton");

const selectionHint = document.querySelector("#selectionHint");

const visitModal = document.querySelector("#visitModal");
const visitForm = document.querySelector("#visitForm");

const openVisitModalButtons =
  document.querySelectorAll("#openVisitModal");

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

const boughtRadio = document.querySelector(
  'input[name="tickets"][value="bought"]'
);

const pendingRadio = document.querySelector(
  'input[name="tickets"][value="pending"]'
);

const boughtRadioCard =
  boughtRadio?.closest(".radio-card") ?? null;

const originalSubmitText =
  submitVisitButton?.textContent?.trim() ||
  "Aggiungi visita";


// ------------------------------------------------------------
// STATO
// ------------------------------------------------------------

const today = stripTime(new Date());

let visibleMonth =
  new Date(today.getFullYear(), today.getMonth(), 1);

let visits = [];
let visitsLoaded = false;

let selectionStart = null;
let selectionEnd = null;

let toastTimer = null;


// ------------------------------------------------------------
// ERRORE PERSONALIZZATO: POSTI ESAURITI
// ------------------------------------------------------------

class CapacityFullError extends Error {
  constructor(fullDates = []) {
    super(CAPACITY_MESSAGE);

    this.name = "CapacityFullError";
    this.code = "capacity-full";
    this.fullDates = fullDates;
  }
}


// ------------------------------------------------------------
// FIRESTORE REALTIME
// ------------------------------------------------------------

const visitsQuery =
  query(
    visitsRef,
    orderBy("startDate", "asc")
  );

onSnapshot(
  visitsQuery,

  (snapshot) => {
    visits = snapshot.docs.map((snapshotDoc) => ({
      id: snapshotDoc.id,
      ...snapshotDoc.data()
    }));

    visitsLoaded = true;

    renderCalendar();
    renderUpcomingVisits();

    // Se il form è aperto e nel frattempo qualcuno prende
    // l'ultimo posto da un altro dispositivo, l'opzione
    // "Biglietti già acquistati" viene disabilitata subito.
    updateCapacityAvailability();
  },

  (error) => {
    console.error("Errore Firestore:", error);

    visitsLoaded = false;

    showToast(
      "Impossibile caricare le visite."
    );
  }
);


// ------------------------------------------------------------
// CALENDARIO
// ------------------------------------------------------------

function renderCalendar() {
  if (!calendarGrid || !monthLabel) {
    return;
  }

  calendarGrid.innerHTML = "";

  monthLabel.textContent =
    new Intl.DateTimeFormat(
      "it-IT",
      {
        month: "long",
        year: "numeric"
      }
    ).format(visibleMonth);


  const firstDay =
    new Date(
      visibleMonth.getFullYear(),
      visibleMonth.getMonth(),
      1
    );


  // JavaScript:
  // domenica = 0
  // noi vogliamo:
  // lunedì = 0
  const mondayBasedOffset =
    (firstDay.getDay() + 6) % 7;


  const gridStart =
    addDays(
      firstDay,
      -mondayBasedOffset
    );


  // 6 settimane fisse:
  // il layout non cambia altezza tra un mese e l'altro.
  for (let i = 0; i < 42; i += 1) {

    const date =
      addDays(gridStart, i);

    const dateKey =
      toDateKey(date);


    const button =
      document.createElement("button");

    button.type = "button";
    button.className = "day-cell";
    button.dataset.date = dateKey;


    const confirmedCount =
      countConfirmedVisitsOnDate(dateKey);


    let ariaLabel =
      new Intl.DateTimeFormat(
        "it-IT",
        {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric"
        }
      ).format(date);


    if (
      confirmedCount >=
      MAX_CONFIRMED_PER_DAY
    ) {
      ariaLabel +=
        " — posti letto confermati esauriti";

      button.dataset.full = "true";
    }


    button.setAttribute(
      "aria-label",
      ariaLabel
    );


    if (
      date.getMonth() !==
      visibleMonth.getMonth()
    ) {
      button.classList.add("outside");
    }


    if (sameDay(date, today)) {
      button.classList.add("today");
    }


    if (isInsideSelection(date)) {
      button.classList.add("selected");
    }


    if (
      (
        selectionStart &&
        sameDay(date, selectionStart)
      ) ||
      (
        selectionEnd &&
        sameDay(date, selectionEnd)
      )
    ) {
      button.classList.add(
        "selection-edge"
      );
    }


    const dayNumber =
      document.createElement("span");

    dayNumber.className =
      "day-number";

    dayNumber.textContent =
      String(date.getDate());


    const eventsContainer =
      document.createElement("span");

    eventsContainer.className =
      "events";


    const dateVisits =
      visits.filter(
        (visit) =>
          visitCoversDate(
            visit,
            dateKey
          )
      );


    dateVisits
      .slice(0, 3)
      .forEach((visit) => {

        const chip =
          document.createElement("span");

        chip.className =
          `event-chip ${
            visit.ticketsBought
              ? "bought"
              : "pending"
          }`;


        chip.textContent =
          `${
            visit.ticketsBought
              ? "✈"
              : "◷"
          } ${visit.name}`;


        chip.title =
          `${visit.name} · ${
            visit.ticketsBought
              ? "biglietti presi"
              : "visita in programma"
          }`;


        eventsContainer.appendChild(
          chip
        );
      });


    if (dateVisits.length > 3) {

      const more =
        document.createElement("span");

      more.className =
        "more-events";

      more.textContent =
        `+${dateVisits.length - 3} altre`;

      eventsContainer.appendChild(
        more
      );
    }


    button.append(
      dayNumber,
      eventsContainer
    );


    button.addEventListener(
      "click",
      () =>
        handleDateSelection(date)
    );


    calendarGrid.appendChild(
      button
    );
  }


  updateSelectionHint();
}


function handleDateSelection(date) {

  const clicked =
    stripTime(date);


  // Primo click:
  // seleziona arrivo.
  if (
    !selectionStart ||
    selectionEnd
  ) {
    selectionStart = clicked;
    selectionEnd = null;

    renderCalendar();

    return;
  }


  // Secondo click:
  // seleziona partenza.
  selectionEnd = clicked;


  // Se l'utente seleziona prima
  // la partenza e poi l'arrivo,
  // invertiamo automaticamente.
  if (
    selectionEnd <
    selectionStart
  ) {
    [
      selectionStart,
      selectionEnd
    ] = [
      selectionEnd,
      selectionStart
    ];
  }


  if (startDateInput) {
    startDateInput.value =
      toDateKey(selectionStart);
  }


  if (endDateInput) {
    endDateInput.value =
      toDateKey(selectionEnd);
  }


  renderCalendar();

  openModal();

  updateCapacityAvailability();
}


function updateSelectionHint() {

  if (!selectionHint) {
    return;
  }


  if (!selectionStart) {
    selectionHint.classList.remove(
      "active"
    );

    selectionHint.textContent =
      "Clicca sul giorno di arrivo.";

    return;
  }


  if (
    selectionStart &&
    !selectionEnd
  ) {
    selectionHint.classList.add(
      "active"
    );

    selectionHint.textContent =
      `Arrivo: ${formatShortDate(selectionStart)}. ` +
      "Ora clicca sul giorno di partenza.";

    return;
  }


  selectionHint.classList.remove(
    "active"
  );
}


function isInsideSelection(date) {

  if (!selectionStart) {
    return false;
  }


  if (!selectionEnd) {
    return sameDay(
      date,
      selectionStart
    );
  }


  return (
    date >= selectionStart &&
    date <= selectionEnd
  );
}


function visitCoversDate(
  visit,
  dateKey
) {

  return (
    typeof visit.startDate ===
      "string" &&

    typeof visit.endDate ===
      "string" &&

    dateKey >=
      visit.startDate &&

    dateKey <=
      visit.endDate
  );
}


// ------------------------------------------------------------
// CAPACITÀ POSTI LETTO
// ------------------------------------------------------------


// IMPORTANTE:
// contiamo SOLO le visite con biglietti acquistati.
// Le visite "In programma" NON occupano posti letto.
function countConfirmedVisitsOnDate(
  dateKey
) {

  return visits.filter(
    (visit) =>
      visit.ticketsBought === true &&
      visitCoversDate(
        visit,
        dateKey
      )
  ).length;
}


// Restituisce tutte le date del range
// che sono già a 2/2 confermati.
function getFullDatesForRange(
  startDate,
  endDate
) {

  if (
    !startDate ||
    !endDate ||
    endDate < startDate
  ) {
    return [];
  }


  return dateKeysBetween(
    startDate,
    endDate
  ).filter(
    (dateKey) =>
      countConfirmedVisitsOnDate(
        dateKey
      ) >=
      MAX_CONFIRMED_PER_DAY
  );
}


// Aggiorna il form quando cambiano
// date o visite realtime.
function updateCapacityAvailability() {

  if (
    !boughtRadio ||
    !pendingRadio
  ) {
    return;
  }


  const startDate =
    startDateInput?.value || "";

  const endDate =
    endDateInput?.value || "";


  if (
    !startDate ||
    !endDate ||
    endDate < startDate
  ) {
    enableBoughtOption();
    hideCapacityWarning();

    return;
  }


  const fullDates =
    getFullDatesForRange(
      startDate,
      endDate
    );


  // Il periodo contiene almeno un giorno pieno.
  if (fullDates.length > 0) {

    disableBoughtOption();


    // Se l'utente aveva già selezionato
    // "Biglietti acquistati",
    // spostiamo automaticamente la visita
    // su "In programma".
    if (boughtRadio.checked) {
      pendingRadio.checked = true;
    }


    showCapacityWarning(
      fullDates
    );

    return;
  }


  enableBoughtOption();
  hideCapacityWarning();
}


function disableBoughtOption() {

  if (!boughtRadio) {
    return;
  }


  boughtRadio.disabled = true;


  if (boughtRadioCard) {

    boughtRadioCard.style.opacity =
      "0.42";

    boughtRadioCard.style.cursor =
      "not-allowed";

    boughtRadioCard.setAttribute(
      "title",
      "Posti letto già esauriti per almeno una delle date selezionate"
    );
  }
}


function enableBoughtOption() {

  if (!boughtRadio) {
    return;
  }


  boughtRadio.disabled = false;


  if (boughtRadioCard) {

    boughtRadioCard.style.opacity =
      "";

    boughtRadioCard.style.cursor =
      "";

    boughtRadioCard.removeAttribute(
      "title"
    );
  }
}


// ------------------------------------------------------------
// AVVISO POSTI ESAURITI
// ------------------------------------------------------------


function ensureCapacityWarningElement() {

  let warning =
    document.querySelector(
      "#capacityWarning"
    );


  if (warning) {
    return warning;
  }


  warning =
    document.createElement("div");


  warning.id =
    "capacityWarning";

  warning.hidden = true;

  warning.setAttribute(
    "role",
    "alert"
  );

  warning.setAttribute(
    "aria-live",
    "assertive"
  );


  // Stile inline intenzionale:
  // così l'avviso funziona ed è evidente
  // anche senza modificare style.css.
  Object.assign(
    warning.style,
    {
      margin:
        "4px 0 18px",

      padding:
        "16px 17px",

      border:
        "1px solid rgba(219, 141, 135, 0.55)",

      borderLeft:
        "3px solid #db8d87",

      borderRadius:
        "10px",

      background:
        "rgba(219, 141, 135, 0.10)",

      color:
        "#f0ebe1",

      fontSize:
        "0.88rem",

      fontWeight:
        "650",

      lineHeight:
        "1.5",

      boxShadow:
        "0 10px 30px rgba(0,0,0,.16)"
    }
  );


  // Lo mettiamo appena sopra
  // al normale messaggio di errore.
  if (formError?.parentNode) {

    formError.parentNode.insertBefore(
      warning,
      formError
    );

  } else if (visitForm) {

    visitForm.appendChild(
      warning
    );
  }


  return warning;
}


function showCapacityWarning(
  fullDates = []
) {

  const warning =
    ensureCapacityWarningElement();


  const datesText =
    fullDates.length > 0

      ? `
        <div
          style="
            margin-top:7px;
            color:#b9b0a5;
            font-size:.78rem;
            font-weight:500;
          "
        >
          Date al completo:
          ${escapeHtml(
            formatDateKeyList(
              fullDates
            )
          )}
        </div>
      `

      : "";


  warning.innerHTML = `
    <div
      style="
        margin-bottom:5px;
        color:#db8d87;
        font-size:.68rem;
        font-weight:900;
        letter-spacing:.14em;
      "
    >
      ATTENZIONE
    </div>

    <div
      style="
        font-size:.93rem;
        font-weight:800;
      "
    >
      ${escapeHtml(
        CAPACITY_MESSAGE
      )}
    </div>

    <div
      style="
        margin-top:5px;
        color:#c9c1b6;
        font-size:.82rem;
        font-weight:500;
      "
    >
      ${escapeHtml(
        CAPACITY_SUBMESSAGE
      )}
    </div>

    ${datesText}
  `;


  warning.hidden = false;
}


function hideCapacityWarning() {

  const warning =
    document.querySelector(
      "#capacityWarning"
    );


  if (warning) {
    warning.hidden = true;
  }
}


// ------------------------------------------------------------
// TRANSACTION FIRESTORE
// PER LE VISITE CONFERMATE
// ------------------------------------------------------------
//
// Collection tecnica:
//
// occupancy
//   └── 2026-09-10
//          count: 1
//
// Ogni giorno ha il proprio contatore.
// La transaction legge TUTTI i giorni della visita.
// Se uno è già a 2, blocca tutto.
// Altrimenti incrementa tutti i giorni e crea la visita.
//
// Questo evita la race condition:
// due persone non possono prendere
// contemporaneamente lo stesso ultimo posto.
// ------------------------------------------------------------


async function addConfirmedVisitAtomically(
  visitData
) {

  if (!visitsLoaded) {

    throw new Error(
      "Il calendario non ha ancora finito di caricare. Riprova tra un momento."
    );
  }


  const dateKeys =
    dateKeysBetween(
      visitData.startDate,
      visitData.endDate
    );


  const occupancyRefs =
    dateKeys.map(
      (dateKey) =>
        doc(
          db,
          "occupancy",
          dateKey
        )
    );


  const newVisitRef =
    doc(visitsRef);


  await runTransaction(
    db,

    async (transaction) => {

      // IMPORTANTE:
      // tutte le letture prima di tutte le scritture.
      const occupancySnapshots = [];


      for (
        const occupancyRef
        of occupancyRefs
      ) {

        const snapshot =
          await transaction.get(
            occupancyRef
          );

        occupancySnapshots.push(
          snapshot
        );
      }


      const resultingCounts = [];
      const fullDates = [];


      occupancySnapshots.forEach(
        (snapshot, index) => {

          const dateKey =
            dateKeys[index];


          const countFromOccupancy =
            snapshot.exists()

              ? normalizeCount(
                  snapshot.data()?.count
                )

              : 0;


          // Serve anche per compatibilità con
          // eventuali visite confermate già presenti
          // PRIMA dell'introduzione di questa feature.
          const countFromExistingVisits =
            countConfirmedVisitsOnDate(
              dateKey
            );


          const currentCount =
            Math.max(
              countFromOccupancy,
              countFromExistingVisits
            );


          if (
            currentCount >=
            MAX_CONFIRMED_PER_DAY
          ) {

            fullDates.push(
              dateKey
            );
          }


          resultingCounts.push(
            currentCount
          );
        }
      );


      // Anche un solo giorno pieno
      // annulla l'intera prenotazione confermata.
      if (fullDates.length > 0) {

        throw new CapacityFullError(
          fullDates
        );
      }


      // Incrementiamo l'occupazione
      // di ogni giorno del soggiorno.
      occupancyRefs.forEach(
        (occupancyRef, index) => {

          transaction.set(
            occupancyRef,

            {
              count:
                resultingCounts[index] +
                1,

              updatedAt:
                serverTimestamp()
            },

            {
              merge: false
            }
          );
        }
      );


      // Infine creiamo la visita confermata.
      transaction.set(
        newVisitRef,

        {
          ...visitData,

          ticketsBought:
            true,

          createdAt:
            serverTimestamp()
        }
      );
    }
  );
}


function normalizeCount(value) {

  const numericValue =
    Number(value);


  if (
    !Number.isFinite(
      numericValue
    ) ||
    numericValue < 0
  ) {
    return 0;
  }


  return Math.floor(
    numericValue
  );
}


// ------------------------------------------------------------
// MODALE / FORM
// ------------------------------------------------------------


openVisitModalButtons.forEach(
  (button) => {

    button.addEventListener(
      "click",
      () => {

        clearSelection();


        if (startDateInput) {
          startDateInput.value = "";
        }


        if (endDateInput) {
          endDateInput.value = "";
        }


        enableBoughtOption();
        hideCapacityWarning();

        openModal();
      }
    );
  }
);


closeModalButton?.addEventListener(
  "click",
  closeModal
);


cancelModalButton?.addEventListener(
  "click",
  closeModal
);


visitModal?.addEventListener(
  "click",
  (event) => {

    if (
      event.target ===
      visitModal
    ) {
      closeModal();
    }
  }
);


startDateInput?.addEventListener(
  "change",
  syncSelectionFromInputs
);


endDateInput?.addEventListener(
  "change",
  syncSelectionFromInputs
);


function openModal() {

  if (!visitModal) {
    return;
  }


  if (formError) {
    formError.textContent = "";
  }


  updateCapacityAvailability();


  if (!visitModal.open) {
    visitModal.showModal();
  }


  window.setTimeout(
    () => {
      visitorNameInput?.focus();
    },
    0
  );
}


function closeModal() {

  if (visitModal?.open) {
    visitModal.close();
  }
}


function syncSelectionFromInputs() {

  const start =
    parseDateKey(
      startDateInput?.value || ""
    );


  const end =
    parseDateKey(
      endDateInput?.value || ""
    );


  selectionStart = start;
  selectionEnd = end;


  if (
    start &&
    end &&
    end < start
  ) {

    setFormError(
      "La partenza non può essere prima dell'arrivo."
    );

  } else {

    setFormError("");
  }


  renderCalendar();

  updateCapacityAvailability();
}


// ------------------------------------------------------------
// SUBMIT
// ------------------------------------------------------------


visitForm?.addEventListener(
  "submit",

  async (event) => {

    event.preventDefault();

    setFormError("");


    const name =
      visitorNameInput?.value.trim() ||
      "";


    const startDate =
      startDateInput?.value ||
      "";


    const endDate =
      endDateInput?.value ||
      "";


    const ticketValue =
      new FormData(
        visitForm
      ).get("tickets");


    // ------------------------
    // Validazioni generali
    // ------------------------

    if (!name) {

      setFormError(
        "Inserisci il tuo nome."
      );

      return;
    }


    if (
      !startDate ||
      !endDate
    ) {

      setFormError(
        "Inserisci arrivo e partenza."
      );

      return;
    }


    if (
      endDate <
      startDate
    ) {

      setFormError(
        "La partenza non può essere prima dell'arrivo."
      );

      return;
    }


    const duration =
      daysBetween(
        startDate,
        endDate
      );


    if (
      duration >
      MAX_VISIT_DAYS
    ) {

      setFormError(
        `La visita non può durare più di ${MAX_VISIT_DAYS} giorni.`
      );

      return;
    }


    if (!visitsLoaded) {

      setFormError(
        "Sto ancora caricando il calendario. Riprova tra un momento."
      );

      return;
    }


    const isConfirmed =
      ticketValue ===
      "bought";


    // ------------------------
    // Controllo immediato UI
    // ------------------------

    if (isConfirmed) {

      const fullDates =
        getFullDatesForRange(
          startDate,
          endDate
        );


      if (
        fullDates.length > 0
      ) {

        if (pendingRadio) {
          pendingRadio.checked = true;
        }


        disableBoughtOption();

        showCapacityWarning(
          fullDates
        );


        setFormError(
          "Per queste date la visita può essere salvata soltanto come “In programma”."
        );

        return;
      }
    }


    setSubmitting(true);


    try {

      const visitData = {
        name,
        startDate,
        endDate
      };


      if (isConfirmed) {

        // -------------------------------------
        // BIGLIETTI GIÀ ACQUISTATI
        // -------------------------------------
        //
        // Occupa un posto letto e quindi
        // DEVE passare dalla transaction.

        await addConfirmedVisitAtomically(
          visitData
        );

      } else {

        // -------------------------------------
        // IN PROGRAMMA
        // -------------------------------------
        //
        // NON occupa posti letto.
        // Può sovrapporsi liberamente anche
        // a due visite già confermate.

        await addDoc(
          visitsRef,

          {
            ...visitData,

            ticketsBought:
              false,

            createdAt:
              serverTimestamp()
          }
        );
      }


      visitForm.reset();

      clearSelection();

      enableBoughtOption();
      hideCapacityWarning();

      closeModal();


      showToast(
        isConfirmed

          ? "Visita confermata ✓"

          : "Visita aggiunta in programma ✓"
      );

    } catch (error) {

      console.error(
        "Errore durante il salvataggio:",
        error
      );


      // -------------------------------------
      // Nel frattempo l'ultimo posto
      // è stato preso da un altro dispositivo.
      // -------------------------------------

      if (
        error instanceof CapacityFullError ||
        error?.code ===
          "capacity-full"
      ) {

        if (pendingRadio) {
          pendingRadio.checked = true;
        }


        disableBoughtOption();


        showCapacityWarning(
          error.fullDates ||
          []
        );


        setFormError(
          "Nel frattempo l'ultimo posto disponibile è stato prenotato. Puoi comunque salvare la visita come “In programma”."
        );


        return;
      }


      if (
        String(
          error?.message || ""
        ).includes(
          "Il calendario non ha ancora finito"
        )
      ) {

        setFormError(
          error.message
        );

        return;
      }


      setFormError(
        "Non riesco a salvare la visita. Controlla Firebase e riprova."
      );

    } finally {

      setSubmitting(false);
    }
  }
);


// ------------------------------------------------------------
// STATO PULSANTE SUBMIT
// ------------------------------------------------------------


function setSubmitting(
  isSubmitting
) {

  if (!submitVisitButton) {
    return;
  }


  submitVisitButton.disabled =
    isSubmitting;


  submitVisitButton.textContent =
    isSubmitting

      ? "Salvataggio…"

      : originalSubmitText;
}


function setFormError(message) {

  if (formError) {
    formError.textContent =
      message;
  }
}


// ------------------------------------------------------------
// LISTA PROSSIME VISITE
// ------------------------------------------------------------


function renderUpcomingVisits() {

  if (
    !upcomingList ||
    !visitCount
  ) {
    return;
  }


  const todayKey =
    toDateKey(today);


  const upcoming =
    visits
      .filter(
        (visit) =>
          typeof visit.endDate ===
            "string" &&

          visit.endDate >=
            todayKey
      )
      .sort(
        (a, b) =>
          String(
            a.startDate
          ).localeCompare(
            String(
              b.startDate
            )
          )
      );


  visitCount.textContent =
    String(upcoming.length);


  if (!upcoming.length) {

    upcomingList.innerHTML =
      '<p class="empty-state">Nessuna visita ancora. Sarai il primo?</p>';

    return;
  }


  upcomingList.innerHTML = "";


  upcoming.forEach(
    (visit) => {

      const row =
        document.createElement(
          "article"
        );

      row.className =
        "visit-row";


      const main =
        document.createElement(
          "div"
        );


      const name =
        document.createElement(
          "p"
        );

      name.className =
        "visit-name";

      name.textContent =
        visit.name ||
        "Ospite";


      const dates =
        document.createElement(
          "p"
        );

      dates.className =
        "visit-dates";

      dates.textContent =
        formatVisitRange(
          visit.startDate,
          visit.endDate
        );


      const status =
        document.createElement(
          "span"
        );

      status.className =
        `status-pill ${
          visit.ticketsBought
            ? "bought"
            : "pending"
        }`;


      status.textContent =
        visit.ticketsBought

          ? "✈ Biglietti presi"

          : "◷ In programma";


      const jump =
        document.createElement(
          "button"
        );

      jump.type = "button";

      jump.className =
        "ghost-button";

      jump.textContent =
        "Vedi";


      jump.addEventListener(
        "click",
        () => {

          const date =
            parseDateKey(
              visit.startDate
            );


          if (!date) {
            return;
          }


          visibleMonth =
            new Date(
              date.getFullYear(),
              date.getMonth(),
              1
            );


          renderCalendar();


          document
            .querySelector(
              ".calendar-card"
            )
            ?.scrollIntoView(
              {
                behavior:
                  "smooth",

                block:
                  "start"
              }
            );
        }
      );


      main.append(
        name,
        dates
      );


      row.append(
        main,
        status,
        jump
      );


      upcomingList.appendChild(
        row
      );
    }
  );
}


// ------------------------------------------------------------
// NAVIGAZIONE MESI
// ------------------------------------------------------------


prevMonthButton?.addEventListener(
  "click",
  () => {

    visibleMonth =
      new Date(
        visibleMonth.getFullYear(),
        visibleMonth.getMonth() - 1,
        1
      );


    renderCalendar();
  }
);


nextMonthButton?.addEventListener(
  "click",
  () => {

    visibleMonth =
      new Date(
        visibleMonth.getFullYear(),
        visibleMonth.getMonth() + 1,
        1
      );


    renderCalendar();
  }
);


todayButton?.addEventListener(
  "click",
  () => {

    visibleMonth =
      new Date(
        today.getFullYear(),
        today.getMonth(),
        1
      );


    renderCalendar();
  }
);


// ------------------------------------------------------------
// UTILITY
// ------------------------------------------------------------


function clearSelection() {

  selectionStart = null;
  selectionEnd = null;

  renderCalendar();
}


function stripTime(date) {

  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
}


function addDays(
  date,
  amount
) {

  const result =
    new Date(date);

  result.setDate(
    result.getDate() +
    amount
  );

  return stripTime(
    result
  );
}


function sameDay(a, b) {

  return (
    a.getFullYear() ===
      b.getFullYear() &&

    a.getMonth() ===
      b.getMonth() &&

    a.getDate() ===
      b.getDate()
  );
}


function toDateKey(date) {

  const year =
    date.getFullYear();


  const month =
    String(
      date.getMonth() + 1
    ).padStart(
      2,
      "0"
    );


  const day =
    String(
      date.getDate()
    ).padStart(
      2,
      "0"
    );


  return (
    `${year}-${month}-${day}`
  );
}


function parseDateKey(value) {

  if (
    !value ||
    typeof value !==
      "string"
  ) {
    return null;
  }


  const parts =
    value
      .split("-")
      .map(Number);


  if (
    parts.length !== 3 ||
    parts.some(
      (part) =>
        !Number.isFinite(part)
    )
  ) {
    return null;
  }


  const [
    year,
    month,
    day
  ] = parts;


  return new Date(
    year,
    month - 1,
    day
  );
}


// Genera tutte le date comprese
// tra arrivo e partenza, INCLUSIVE.
function dateKeysBetween(
  startDate,
  endDate
) {

  const start =
    parseDateKey(
      startDate
    );


  const end =
    parseDateKey(
      endDate
    );


  if (
    !start ||
    !end ||
    end < start
  ) {
    return [];
  }


  const keys = [];

  let cursor = start;
  let safetyCounter = 0;


  while (
    cursor <= end &&
    safetyCounter <=
      MAX_VISIT_DAYS + 1
  ) {

    keys.push(
      toDateKey(cursor)
    );


    cursor =
      addDays(
        cursor,
        1
      );


    safetyCounter += 1;
  }


  return keys;
}


function formatShortDate(date) {

  return new Intl.DateTimeFormat(
    "it-IT",
    {
      day: "numeric",
      month: "short"
    }
  ).format(date);
}


function formatVisitRange(
  startDate,
  endDate
) {

  const start =
    parseDateKey(
      startDate
    );


  const end =
    parseDateKey(
      endDate
    );


  if (
    !start ||
    !end
  ) {

    return "Date non disponibili";
  }


  const startText =
    new Intl.DateTimeFormat(
      "it-IT",
      {
        day: "numeric",
        month: "short"
      }
    ).format(start);


  const endText =
    new Intl.DateTimeFormat(
      "it-IT",
      {
        day: "numeric",
        month: "short",
        year: "numeric"
      }
    ).format(end);


  return (
    `${startText} → ${endText}`
  );
}


function formatDateKeyList(
  dateKeys
) {

  const uniqueKeys =
    [...new Set(dateKeys)];


  const labels =
    uniqueKeys
      .slice(0, 4)
      .map(
        (dateKey) => {

          const date =
            parseDateKey(
              dateKey
            );


          if (!date) {
            return dateKey;
          }


          return new Intl.DateTimeFormat(
            "it-IT",
            {
              day: "numeric",
              month: "short"
            }
          ).format(date);
        }
      );


  if (
    uniqueKeys.length > 4
  ) {

    labels.push(
      `+${
        uniqueKeys.length - 4
      } altre`
    );
  }


  return labels.join(
    ", "
  );
}


function daysBetween(
  startDate,
  endDate
) {

  const start =
    parseDateKey(
      startDate
    );


  const end =
    parseDateKey(
      endDate
    );


  if (
    !start ||
    !end
  ) {
    return 0;
  }


  return Math.round(
    (end - start) /
    86_400_000
  );
}


function showToast(message) {

  if (!toast) {
    return;
  }


  window.clearTimeout(
    toastTimer
  );


  toast.textContent =
    message;


  toast.classList.add(
    "visible"
  );


  toastTimer =
    window.setTimeout(
      () => {

        toast.classList.remove(
          "visible"
        );

      },
      2800
    );
}


function escapeHtml(value) {

  return String(value)

    .replaceAll(
      "&",
      "&amp;"
    )

    .replaceAll(
      "<",
      "&lt;"
    )

    .replaceAll(
      ">",
      "&gt;"
    )

    .replaceAll(
      '"',
      "&quot;"
    )

    .replaceAll(
      "'",
      "&#039;"
    );
}


// ------------------------------------------------------------
// PRIMO RENDER
// ------------------------------------------------------------

renderCalendar();
renderUpcomingVisits();
