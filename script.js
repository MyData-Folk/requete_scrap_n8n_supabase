// ===================================================================================
// --- CONFIGURATION OBLIGATOIRE ---
// TODO: Remplacez ces valeurs par vos propres informations Supabase et n8n
// ===================================================================================
const N8N_WEBHOOK_URL = 'https://n8n.e-hotelmanager.com/webhook/webhook-test-hotels';
const SUPABASE_URL = 'https://supabase.e-hotelmanager.com';
const SUPABASE_ANON_KEY = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJzdXBhYmFzZSIsImlhdCI6MTc1Nzc5NDQ0MCwiZXhwIjo0OTEzNDY4MDQwLCJyb2xlIjoiYW5vbiJ9.e5A-TNos5FhSqrud9MIiz5ZsJr-GsSSdYu39h7jiNos';

// ===================================================================================

// --- ÉTAT DE L'APPLICATION ET CLIENTS ---
let allHotels = [];
let selectedHotels = [];
let priceChartInstance = null;
let supabaseClient = null;

// --- SÉLECTION DES ÉLÉMENTS DU DOM ---
const fileStatusMessage = document.getElementById('fileStatusMessage'),
    searchFieldset = document.getElementById('searchFieldset'),
    searchBtn = document.getElementById('searchBtn'),
    searchResultsContainer = document.getElementById('searchResultsContainer'),
    hotelsListDiv = document.getElementById('hotelsList'),
    selectedHotelsContainer = document.getElementById('selectedHotelsContainer'),
    selectedHotelsListDiv = document.getElementById('selectedHotelsList'),
    collectDataBtn = document.getElementById('collectDataBtn'),
    runSelector = document.getElementById('runSelector'),
    refreshRunsBtn = document.getElementById('refreshRunsBtn'),
    dashboardStatus = document.getElementById('dashboardStatus'),
    dashboardContent = document.getElementById('dashboardContent'),
    toastContainer = document.getElementById('toastContainer'),
    jsonFileLoader = document.getElementById('jsonFileLoader'),
    fileNameSpan = document.getElementById('fileName');

// --- FONCTIONS UTILITAIRES ---
const showToast = (message, type = 'success') => {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<i class="fas ${type === 'error' ? 'fa-exclamation-circle' : 'fa-check-circle'} mr-3"></i> ${message}`;
    toastContainer.appendChild(toast);
    setTimeout(() => { toast.classList.add('show'); }, 10);
    setTimeout(() => {
        toast.classList.remove('show');
        toast.addEventListener('transitionend', () => toast.remove());
    }, 4000);
};

const toggleButtonLoading = (button, isLoading) => {
    if (isLoading) {
        button.disabled = true;
        button.dataset.originalText = button.innerHTML;
        button.innerHTML = '<div class="spinner"></div>';
    } else {
        button.disabled = false;
        if (button.dataset.originalText) {
            button.innerHTML = button.dataset.originalText;
        }
    }
};

// --- LOGIQUE DE L'APPLICATION ---

/**
 * Initialise le client Supabase seulement si les identifiants sont valides.
 * @returns {boolean} True si le client est initialisé, sinon false.
 */
function initializeSupabase() {
    if (SUPABASE_URL && SUPABASE_URL !== 'VOTRE_URL_SUPABASE' && SUPABASE_ANON_KEY && SUPABASE_ANON_KEY !== 'VOTRE_CLE_ANON_SUPABASE') {
        supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        return true;
    }
    return false;
}

const processLoadedData = (jsonData, source) => {
    if (!Array.isArray(jsonData)) throw new Error("Le JSON doit être un tableau.");
    allHotels = jsonData.map((hotel, index) => ({ ...hotel, id: index }));
    fileStatusMessage.textContent = `${allHotels.length} hôtels chargés depuis ${source}.`;
    fileStatusMessage.className = 'status-success';
    fileNameSpan.textContent = source;
    searchFieldset.disabled = false;
};

const loadRuns = async () => {
    if (!supabaseClient) {
        dashboardStatus.textContent = "Veuillez configurer vos identifiants Supabase dans script.js.";
        dashboardStatus.className = 'status-error';
        return;
    }
    toggleButtonLoading(refreshRunsBtn, true);
    dashboardStatus.textContent = "Chargement des collectes...";
    dashboardStatus.className = 'status-info';
    dashboardContent.style.display = 'none';
    try {
        const { data, error } = await supabaseClient
            .from('collectes')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(10);
        if (error) throw error;

        if (data.length === 0) {
            dashboardStatus.textContent = "Aucune collecte trouvée. Lancez-en une pour voir les résultats.";
            runSelector.innerHTML = '';
        } else {
            runSelector.innerHTML = data.map(run => `<option value="${run.id}">Collecte du ${new Date(run.created_at).toLocaleString('fr-FR')}</option>`).join('');
            dashboardStatus.textContent = "";
            await displayRunData(runSelector.value);
        }
    } catch (error) {
        dashboardStatus.textContent = `Erreur: Impossible de charger les collectes. (${error.message})`;
        dashboardStatus.className = 'status-error';
        showToast("Erreur de connexion à Supabase.", "error");
    } finally {
        toggleButtonLoading(refreshRunsBtn, false);
    }
};

const displayRunData = async (collecteId) => {
    if (!collecteId || !supabaseClient) return;
    dashboardStatus.textContent = `Chargement des données pour la collecte #${collecteId}...`;
    dashboardContent.style.display = 'none';
    try {
        const { data, error } = await supabaseClient
            .from('tarifs')
            .select('*')
            .eq('collecte_id', collecteId)
            .order('date_tarif', { ascending: true });
        if (error) throw error;

        if (data.length === 0) {
            dashboardStatus.textContent = "Aucun tarif trouvé pour cette collecte.";
            return;
        }
        dashboardContent.style.display = 'block';
        dashboardStatus.className = "hidden";

        const dateLabels = [...new Set(data.map(t => new Date(t.date_tarif).toLocaleDateString('fr-FR')))].sort((a, b) => new Date(a.split('/').reverse().join('-')) - new Date(b.split('/').reverse().join('-')));
        const hotels = [...new Set(data.map(t => t.hotel_nom))];
        
        const datasetsForChart = hotels.map(hotelName => {
            const prices = dateLabels.map(dateLabel => {
                const tarifData = data.find(d => d.hotel_nom === hotelName && new Date(d.date_tarif).toLocaleDateString('fr-FR') === dateLabel);
                return tarifData ? tarifData.tarif : null;
            });
            const color = `rgba(${Math.floor(Math.random()*155)+100}, ${Math.floor(Math.random()*155)+100}, ${Math.floor(Math.random()*155)+100}, 1)`;
            return { label: hotelName, data: prices, borderColor: color, backgroundColor: color.replace('1)', '0.1)'), tension: 0.4 };
        });
        if (priceChartInstance) priceChartInstance.destroy();
        const ctx = document.getElementById('priceChart').getContext('2d');
        priceChartInstance = new Chart(ctx, { type: 'line', data: { labels: dateLabels, datasets: datasetsForChart }, options: { responsive: true, maintainAspectRatio: false } });

        const tableHeaders = ['Concurrent', ...dateLabels].map(h => `<th>${h}</th>`).join('');
        const tableBodyRows = hotels.map(hotelName => {
             const priceCells = dateLabels.map(dateLabel => {
                 const tarifData = data.find(d => d.hotel_nom === hotelName && new Date(d.date_tarif).toLocaleDateString('fr-FR') === dateLabel);
                 return `<td>${tarifData ? tarifData.tarif + ' €' : 'N/A'}</td>`;
            }).join('');
            return `<tr><td>${hotelName}</td>${priceCells}</tr>`;
        }).join('');
        document.getElementById('priceTableContainer').innerHTML = `<table class="price-table"><thead><tr>${tableHeaders}</tr></thead><tbody>${tableBodyRows}</tbody></table>`;
    } catch (error) {
        dashboardStatus.textContent = `Erreur: Impossible de charger les tarifs. (${error.message})`;
        dashboardStatus.className = 'status-error';
    }
};

const renderSelectedHotels = () => {
    if (selectedHotels.length > 0) {
        selectedHotelsContainer.classList.add('show');
        selectedHotelsListDiv.innerHTML = selectedHotels.map(hotel => `
            <div class="hotel-item">
                <div class="hotel-info"><div class="hotel-name">${hotel.nom_commercial}</div></div>
                <button class="btn-secondary !bg-red-100 !text-red-700 hover:!bg-red-200 remove-btn" data-hotel-id="${hotel.id}"><i class="fas fa-trash"></i></button>
            </div>
        `).join('');
    } else {
        selectedHotelsContainer.classList.remove('show');
    }
};

// --- GESTIONNAIRES D'ÉVÉNEMENTS ---

document.addEventListener('DOMContentLoaded', () => {
    if (initializeSupabase()) {
        loadRuns();
    } else {
        dashboardStatus.textContent = "Veuillez configurer vos identifiants Supabase dans script.js.";
        dashboardStatus.className = 'status-error';
    }

    fetch('data.json')
        .then(response => response.ok ? response.json() : Promise.reject('Fichier non trouvé.'))
        .then(data => processLoadedData(data, 'data.json (par défaut)'))
        .catch(() => {
            fileStatusMessage.textContent = '`data.json` non trouvé. Chargez un fichier manuellement.';
            fileStatusMessage.className = 'status-error';
        });
});

jsonFileLoader.addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try { 
            processLoadedData(JSON.parse(e.target.result), `"${file.name}"`);
        } catch (error) { 
            showToast(`Erreur de lecture: ${error.message}`, 'error');
            fileStatusMessage.textContent = `Erreur de lecture du fichier.`;
            fileStatusMessage.className = 'status-error';
            searchFieldset.disabled = true;
        }
    };
    reader.readAsText(file);
});

searchBtn.addEventListener('click', () => {
    const postalCode = document.getElementById('postalCode').value.trim();
    const stars = document.getElementById('stars').value;
    if (!postalCode || !stars) {
        return showToast("Veuillez remplir le code postal et les étoiles.", "error");
    }
    const filteredHotels = allHotels.filter(hotel => {
        const classementValue = parseInt(String(hotel.classement).split(' ')[0], 10);
        return hotel.code_postal === postalCode && classementValue === parseInt(stars, 10);
    });
    
    searchResultsContainer.classList.add('show');
    if (filteredHotels.length > 0) {
        hotelsListDiv.innerHTML = filteredHotels.map(hotel => {
            const isSelected = selectedHotels.some(sh => sh.id === hotel.id);
            return `
                <div class="hotel-item">
                    <div class="hotel-info">
                        <div class="hotel-name">${hotel.nom_commercial}</div>
                        <div class="hotel-details">${hotel.adresse}, ${hotel.code_postal}</div>
                    </div>
                    <button class="btn-secondary add-btn" data-hotel-id="${hotel.id}" ${isSelected ? 'disabled' : ''}>
                        ${isSelected ? '✔' : 'Ajouter'}
                    </button>
                </div>`;
        }).join('');
    } else {
        hotelsListDiv.innerHTML = `<p class="text-center text-gray-500 p-4">Aucun hôtel trouvé pour ces critères.</p>`;
    }
});

document.addEventListener('click', (e) => {
    const addBtn = e.target.closest('.add-btn');
    const removeBtn = e.target.closest('.remove-btn');
    if (addBtn) {
        const hotelId = parseInt(addBtn.dataset.hotelId, 10);
        const hotelToAdd = allHotels.find(h => h.id === hotelId);
        if (hotelToAdd && !selectedHotels.some(sh => sh.id === hotelId)) {
            selectedHotels.push(hotelToAdd);
            addBtn.disabled = true;
            addBtn.textContent = '✔';
            renderSelectedHotels();
        }
    } else if (removeBtn) {
        const hotelId = parseInt(removeBtn.dataset.hotelId, 10);
        selectedHotels = selectedHotels.filter(h => h.id !== hotelId);
        const correspondingAddButton = hotelsListDiv.querySelector(`.add-btn[data-hotel-id="${hotelId}"]`);
        if (correspondingAddButton) {
            correspondingAddButton.disabled = false;
            correspondingAddButton.textContent = 'Ajouter';
        }
        renderSelectedHotels();
    }
});

collectDataBtn.addEventListener('click', async () => {
    const startDate = document.getElementById('startDate').value;
    const endDate = document.getElementById('endDate').value;
    if (selectedHotels.length === 0 || !startDate || !endDate || new Date(endDate) < new Date(startDate)) {
        return showToast("Vérifiez votre sélection d'hôtels et les dates.", "error");
    }
    const payload = { startDate, endDate, targets: selectedHotels.map(h => ({ name: h.nom_commercial, url: h.site_internet })) };
    toggleButtonLoading(collectDataBtn, true);
    try {
        const response = await fetch(N8N_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        if (!response.ok) throw new Error(`Erreur du serveur: ${response.status}`);
        showToast("Collecte lancée avec succès !", "success");
        setTimeout(loadRuns, 3000);
    } catch (error) {
        showToast(`Échec du lancement : ${error.message}`, "error");
    } finally {
        toggleButtonLoading(collectDataBtn, false);
    }
});

refreshRunsBtn.addEventListener('click', loadRuns);
runSelector.addEventListener('change', (e) => displayRunData(e.target.value));