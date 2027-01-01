let spotlightInterval = null;
let currentSlideIndex = 0;
let deferredPrompt;
const HISTORY_STORAGE_KEY = 'anitox_watch_history';

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        const repoName = window.location.pathname.split('/')[1];
        const isGitHubPages = window.location.origin.includes('github.io');
        const basePath = isGitHubPages ? `/${repoName}/` : '/';
        const swUrl = `${basePath}sw.js`;

        navigator.serviceWorker.register(swUrl, { scope: basePath })
            .then((reg) => console.log('PWA ServiceWorker registered with scope:', reg.scope))
            .catch((err) => console.warn('ServiceWorker registration failed:', err));
    });
}

// Helper: Determine current anime season & year dynamically
function getCurrentSeason() {
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    let season = 'WINTER';
    if (month >= 4 && month <= 6) season = 'SPRING';
    else if (month >= 7 && month <= 9) season = 'SUMMER';
    else if (month >= 10 && month <= 12) season = 'FALL';

    return { season, year };
}

// Helper: Normalize AniList media object to card format
function mapAniListCard(item) {
    return {
        id: item.id,
        title: item.title.english || item.title.romaji,
        image: item.coverImage.large || item.coverImage.extraLarge,
        rating: item.averageScore ? (item.averageScore / 10).toFixed(1) : 'N/A',
        type: item.format || 'TV'
    };
}

// Fetch Spotlight + ALL categories from AniList in ONE single request
async function fetchAllAniListData() {
    const { season, year } = getCurrentSeason();

    const query = `
        query {
            spotlight: Page(page: 1, perPage: 8) {
                media(type: ANIME, status: RELEASING, sort: [TRENDING_DESC, POPULARITY_DESC], isAdult: false) {
                    id
                    title { english romaji }
                    bannerImage
                    coverImage { extraLarge large }
                }
            }
            trending_this_week: Page(page: 1, perPage: 15) {
                media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {
                    id
                    title { english romaji }
                    coverImage { extraLarge large }
                    averageScore
                    format
                }
            }
            top_anime: Page(page: 1, perPage: 15) {
                media(type: ANIME, format: TV, sort: SCORE_DESC, isAdult: false) {
                    id
                    title { english romaji }
                    coverImage { extraLarge large }
                    averageScore
                    format
                }
            }
            top_anime_movies: Page(page: 1, perPage: 15) {
                media(type: ANIME, format: MOVIE, sort: SCORE_DESC, isAdult: false) {
                    id
                    title { english romaji }
                    coverImage { extraLarge large }
                    averageScore
                    format
                }
            }
            new_season_arrivals: Page(page: 1, perPage: 15) {
                media(type: ANIME, season: ${season}, seasonYear: ${year}, status_in: [RELEASING, FINISHED], sort: POPULARITY_DESC, isAdult: false) {
                    id
                    title { english romaji }
                    coverImage { extraLarge large }
                    averageScore
                    format
                }
            }
            action_zone: Page(page: 1, perPage: 15) {
                media(type: ANIME, genre_in: ["Action"], sort: POPULARITY_DESC, isAdult: false) {
                    id
                    title { english romaji }
                    coverImage { extraLarge large }
                    averageScore
                    format
                }
            }
            romance_drama: Page(page: 1, perPage: 15) {
                media(type: ANIME, genre_in: ["Romance", "Drama"], sort: POPULARITY_DESC, isAdult: false) {
                    id
                    title { english romaji }
                    coverImage { extraLarge large }
                    averageScore
                    format
                }
            }
            high_rated_gems: Page(page: 1, perPage: 15) {
                media(type: ANIME, sort: SCORE_DESC, isAdult: false) {
                    id
                    title { english romaji }
                    coverImage { extraLarge large }
                    averageScore
                    format
                }
            }
            upcoming_anime: Page(page: 1, perPage: 15) {
                media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) {
                    id
                    title { english romaji }
                    coverImage { extraLarge large }
                    averageScore
                    format
                }
            }
        }
    `;

    try {
        const res = await fetch('https://graphql.anilist.co', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({ query })
        });

        if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
        const json = await res.json();
        return json?.data || null;
    } catch (err) {
        console.warn('AniList batch fetch failed:', err);
        return null;
    }
}

// Render Hero Spotlight Carousel
function renderSpotlight(spotlightList) {
    const container = document.getElementById('spotlight-carousel');
    if (!container || !spotlightList || spotlightList.length === 0) return;

    const slidesHTML = spotlightList.map((item, index) => {
        const bgImg = item.image_horizontal || item.image;
        const logoUrl = item.image_title || item.iamge_title;
        const titleContent = logoUrl
            ? `<img src="${logoUrl}" alt="${item.title}" class="spotlight-title-img" />`
            : `<h1 class="spotlight-title-text">${item.title}</h1>`;

        return `
            <div class="spotlight-slide ${index === 0 ? 'active' : ''}" data-index="${index}">
                <img src="${bgImg}" alt="${item.title}" class="spotlight-bg" loading="lazy" />
                <div class="spotlight-overlay"></div>
                <div class="spotlight-content">
                    ${titleContent}
                    <div class="spotlight-actions">
                        <a href="watch/?id=${encodeURIComponent(item.id)}" class="spotlight-btn-watch">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                                <polygon points="5 3 19 12 5 21 5 3"></polygon>
                            </svg>
                            <span>Watch Now</span>
                        </a>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    const dotsHTML = `
        <div class="spotlight-dots">
            ${spotlightList.map((_, i) => `
                <button class="spotlight-dot ${i === 0 ? 'active' : ''}" onclick="goToSlide(${i})" aria-label="Slide ${i + 1}"></button>
            `).join('')}
        </div>
    `;

    container.innerHTML = slidesHTML + dotsHTML;
    startSpotlightTimer();
}

function goToSlide(index) {
    const slides = document.querySelectorAll('.spotlight-slide');
    const dots = document.querySelectorAll('.spotlight-dot');
    if (!slides.length) return;

    slides.forEach(slide => slide.classList.remove('active'));
    dots.forEach(dot => dot.classList.remove('active'));

    currentSlideIndex = (index + slides.length) % slides.length;

    slides[currentSlideIndex].classList.add('active');
    if (dots[currentSlideIndex]) {
        dots[currentSlideIndex].classList.add('active');
    }
}

function startSpotlightTimer() {
    if (spotlightInterval) clearInterval(spotlightInterval);
    spotlightInterval = setInterval(() => {
        goToSlide(currentSlideIndex + 1);
    }, 3000);
}

// Create Anime Card HTML
function createCardHTML(anime) {
    const rating = anime.rating || 'N/A';
    const type = anime.type || 'TV';

    return `
        <a href="anime/?id=${encodeURIComponent(anime.id)}" class="anime-card" data-id="${anime.id}">
            <img
                src="${anime.image}"
                alt="${anime.title}"
                loading="lazy"
                onerror="this.src='https://placehold.co/165x240/111/fff?text=No+Cover'"
            />
            <h3 title="${anime.title}">${anime.title}</h3>
            <div class="card-meta">
                <span class="card-rating">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                    </svg>
                    ${rating}
                </span>
                <span class="card-type">${type}</span>
            </div>
        </a>
    `;
}

// Load Watch History from localStorage
function loadWatchHistory() {
    const container = document.getElementById('continue_watching');
    const section = document.getElementById('continue-watching-section');

    let historyList = [];
    try {
        const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed?.watch_history)) {
                historyList = parsed.watch_history;
            }
        }
    } catch (e) {
        console.error('Failed to parse watch history:', e);
    }

    if (!container) return;

    if (!historyList.length) {
        if (section) section.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    if (section) section.style.display = 'block';

    const repoName = window.location.pathname.split('/')[1];
    const basePath = window.location.origin.includes('github.io') ? `/${repoName}/` : './';

    container.innerHTML = historyList.map(item => `
        <div class="history-card-wrapper" style="position: relative; display: inline-block;">
            <a href="${basePath}watch/?id=${encodeURIComponent(item.ani_id)}&ep=${item.episode}" class="anime-card" style="text-decoration: none; color: inherit;">
                <div style="position: relative; overflow: hidden; border-radius: 8px;">
                    <img
                        src="${item.anime_thumbnail || 'https://placehold.co/165x240/111/fff?text=No+Cover'}"
                        alt="${item.title_eng}"
                        loading="lazy"
                        onerror="this.src='https://placehold.co/165x240/111/fff?text=No+Cover'"
                    />
                    <span style="position: absolute; bottom: 6px; right: 6px; background: rgba(0,0,0,0.85); color: #fff; padding: 2px 6px; border-radius: 4px; font-size: 0.72rem; font-weight: 700; border: 1px solid var(--red, #f00);">
                        EP ${item.episode}
                    </span>
                </div>
                <h3 title="${item.title_eng}">${item.title_eng}</h3>
            </a>
            <button
                onclick="removeHistoryItem(${item.ani_id})"
                title="Remove from history"
                style="position: absolute; top: 6px; right: 6px; background: rgba(0,0,0,0.7); border: none; color: #fff; width: 22px; height: 22px; border-radius: 50%; cursor: pointer; font-size: 11px; display: flex; align-items: center; justify-content: center; z-index: 5;">
                ✕
            </button>
        </div>
    `).join('');
}

// Global function to remove an item from watch history
window.removeHistoryItem = function(aniId) {
    try {
        const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.watch_history)) {
            parsed.watch_history = parsed.watch_history.filter(item => Number(item.ani_id) !== Number(aniId));
            localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(parsed));
            loadWatchHistory();
        }
    } catch (e) {
        console.error('Failed to delete history item:', e);
    }
};

// Main Loader: AniList live data + local JSON for Hindi & fallback
async function loadAnimeCatalog() {
    loadWatchHistory();

    // 1. Fetch all live categories from AniList in ONE request
    const aniData = await fetchAllAniListData();

    if (aniData) {
        const spotlightList = (aniData.spotlight?.media || [])
            .filter(item => item.bannerImage || item.coverImage?.extraLarge)
            .map(item => ({
                id: item.id,
                title: item.title.english || item.title.romaji,
                image_horizontal: item.bannerImage || item.coverImage.extraLarge,
                image: item.coverImage.extraLarge || item.coverImage.large,
                image_title: null
            }));

        if (spotlightList.length > 0) {
            renderSpotlight(spotlightList);
        }

        const liveCategories = [
            'trending_this_week',
            'top_anime',
            'new_season_arrivals',
            'top_anime_movies',
            'action_zone',
            'romance_drama',
            'high_rated_gems',
            'upcoming_anime'
        ];

        liveCategories.forEach(category => {
            const el = document.getElementById(category);
            const media = aniData[category]?.media;
            if (el && Array.isArray(media)) {
                el.innerHTML = media.map(item => createCardHTML(mapAniListCard(item))).join('');
            }
        });
    }

    // 2. Load local JSON for "available_hindi" and fallback if AniList fails
    try {
        const repoName = window.location.pathname.split('/')[1];
        const basePath = window.location.origin.includes('github.io') ? `/${repoName}/` : './';

        const res = await fetch(`${basePath}assets/data/anime_data.json`);
        if (!res.ok) throw new Error(`HTTP error! Status: ${res.status}`);

        const data = await res.json();

        const hindiEl = document.getElementById('available_hindi');
        if (hindiEl && Array.isArray(data.available_hindi)) {
            hindiEl.innerHTML = data.available_hindi.map(createCardHTML).join('');
        }

        if (!aniData) {
            if (data.spotlight) renderSpotlight(data.spotlight);

            const fallbackCategories = [
                'trending_this_week',
                'top_anime',
                'new_season_arrivals',
                'top_anime_movies',
                'action_zone',
                'romance_drama',
                'high_rated_gems'
            ];

            fallbackCategories.forEach(category => {
                const el = document.getElementById(category);
                if (el && Array.isArray(data[category])) {
                    el.innerHTML = data[category].map(createCardHTML).join('');
                }
            });
        }
    } catch (err) {
        console.error('Failed to load local anime data:', err);
    }
}

document.addEventListener('DOMContentLoaded', loadAnimeCatalog);