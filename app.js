/**
 * WebGIS Kuala Lumpur — app.js
 * Leaflet-based interactive map with strict KL boundary filtering,
 * custom markers, and custom popup panel.
 */

(function () {
    'use strict';

    // ───────── CONFIG ─────────
    const KL_CENTER = [3.1390, 101.6869];
    const DEFAULT_ZOOM = 12;
    const KL_BOUNDS = L.latLngBounds(
        [2.99, 101.58],   // Southwest
        [3.28, 101.79]    // Northeast
    );

    const AMENITY_CONFIG = {
        school:     { emoji: '🏫', label: 'Sekolah',       color: '#f59e0b', size: 10 },
        hospital:   { emoji: '🏥', label: 'Rumah Sakit',   color: '#ef4444', size: 12 },
        university: { emoji: '🎓', label: 'Universitas',   color: '#8b5cf6', size: 12 },
        college:    { emoji: '📚', label: 'Kolese',         color: '#06b6d4', size: 11 },
    };

    // ───────── STATE ─────────
    let map;
    let klBoundaryPolygon = null;   // Turf polygon for point-in-polygon
    let klBoundaryLayer = null;
    let allMarkers = [];            // { marker, feature, amenity }
    let currentFilter = 'all';
    let selectedMarkerEl = null;

    // ───────── INIT MAP ─────────
    function initMap() {
        map = L.map('map', {
            center: KL_CENTER,
            zoom: DEFAULT_ZOOM,
            maxBounds: KL_BOUNDS.pad(0.15),
            maxBoundsViscosity: 0.9,
            minZoom: 11,
            maxZoom: 18,
            zoomControl: true,
            attributionControl: true,
        });

        // Dark basemap — CartoDB Dark Matter
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>',
            subdomains: 'abcd',
            maxZoom: 19,
        }).addTo(map);

        // Close popup when clicking map background
        map.on('click', () => closePopup());
    }

    // ───────── LOAD & PARSE DATA ─────────
    async function loadData() {
        try {
            // 1. Load GADM boundary to extract KL polygon
            const gadmRes = await fetch('geografis/gadm41_MYS_1.json');
            const gadmData = await gadmRes.json();

            const klFeature = gadmData.features.find(f =>
                f.properties.NAME_1 === 'KualaLumpur' || f.properties.NAME_1 === 'Kuala Lumpur'
            );

            if (!klFeature) {
                console.error('KL boundary not found in GADM data');
                return;
            }

            // Store as Turf polygon for spatial filtering
            klBoundaryPolygon = klFeature;

            // Draw KL boundary on map
            klBoundaryLayer = L.geoJSON(klFeature, {
                style: {
                    color: '#818cf8',
                    weight: 2.5,
                    opacity: 0.7,
                    fillColor: '#818cf8',
                    fillOpacity: 0.04,
                    dashArray: '8, 6',
                },
            }).addTo(map);

            // Fit map to KL boundary
            map.fitBounds(klBoundaryLayer.getBounds(), { padding: [40, 40] });

            // 2. Load KL facilities data
            const dataRes = await fetch('data/kualalumpur.geojson');
            const facilityData = await dataRes.json();

            // 3. Filter & render features strictly inside KL
            processFacilities(facilityData);

            // Hide loader
            setTimeout(() => {
                document.getElementById('loading-overlay').classList.add('fade-out');
            }, 600);

        } catch (err) {
            console.error('Failed to load data:', err);
            document.querySelector('.loader-text').textContent = 'Gagal memuat data!';
        }
    }

    // ───────── PROCESS & FILTER FACILITIES ─────────
    function processFacilities(geojson) {
        const features = geojson.features || [];
        let insideCount = 0;

        features.forEach(feature => {
            if (!feature.geometry || feature.geometry.type !== 'Point') return;

            const coords = feature.geometry.coordinates; // [lng, lat]
            const amenity = (feature.properties.amenity || '').toLowerCase();

            // Skip unknown amenities
            if (!AMENITY_CONFIG[amenity]) return;

            // ── Strict KL filter using Turf.js point-in-polygon ──
            try {
                const point = turf.point(coords);
                const inside = turf.booleanPointInPolygon(point, klBoundaryPolygon);
                if (!inside) return;
            } catch (e) {
                // Fallback: bounding box check
                const lat = coords[1], lng = coords[0];
                if (lat < 3.03 || lat > 3.24 || lng < 101.60 || lng > 101.76) return;
            }

            insideCount++;

            // Create marker
            const cfg = AMENITY_CONFIG[amenity];
            const markerEl = document.createElement('div');
            markerEl.className = `custom-marker ${amenity}`;
            markerEl.style.width = cfg.size + 'px';
            markerEl.style.height = cfg.size + 'px';

            const icon = L.divIcon({
                className: '',
                html: markerEl.outerHTML,
                iconSize: [cfg.size, cfg.size],
                iconAnchor: [cfg.size / 2, cfg.size / 2],
            });

            const marker = L.marker([coords[1], coords[0]], { icon })
                .addTo(map);

            // Click handler
            marker.on('click', (e) => {
                L.DomEvent.stopPropagation(e);
                selectMarker(marker, feature, amenity);
            });

            allMarkers.push({ marker, feature, amenity });
        });

        // Update counter
        document.getElementById('feature-count').textContent = insideCount;
    }

    // ───────── SELECT MARKER & SHOW POPUP ─────────
    function selectMarker(marker, feature, amenity) {
        // Deselect previous
        if (selectedMarkerEl) {
            selectedMarkerEl.classList.remove('selected', 'pulse');
        }

        // Select new
        const el = marker.getElement();
        if (el) {
            const inner = el.querySelector('.custom-marker');
            if (inner) {
                inner.classList.add('selected', 'pulse');
                selectedMarkerEl = inner;
            }
        }

        // Pan to marker
        map.panTo(marker.getLatLng(), { animate: true, duration: 0.4 });

        // Populate popup
        showPopup(feature, amenity);
    }

    // ───────── SHOW CUSTOM POPUP PANEL ─────────
    function showPopup(feature, amenity) {
        const props = feature.properties;
        const coords = feature.geometry.coordinates;
        const cfg = AMENITY_CONFIG[amenity];

        // Icon
        const iconWrapper = document.getElementById('popup-icon-wrapper');
        iconWrapper.className = `popup-icon-wrapper ${amenity}`;
        document.getElementById('popup-icon').textContent = cfg.emoji;

        // Category badge
        const catEl = document.getElementById('popup-category');
        catEl.textContent = cfg.label;
        catEl.className = `popup-category ${amenity}`;

        // Name
        const name = props.name || 'Tanpa Nama';
        document.getElementById('popup-name').textContent = name;

        // Build body rows
        const body = document.getElementById('popup-body');
        body.innerHTML = '';

        const rows = [];

        if (props.amenity) {
            rows.push({ icon: '🏷️', label: 'Tipe Fasilitas', value: capitalize(props.amenity) });
        }
        if (props.operator) {
            rows.push({ icon: '🏢', label: 'Operator', value: props.operator });
        }
        if (props.operator_type) {
            rows.push({ icon: '📋', label: 'Tipe Operator', value: capitalize(props.operator_type) });
        }
        if (props.opening_hours) {
            rows.push({ icon: '🕐', label: 'Jam Operasional', value: props.opening_hours });
        }
        if (props.access) {
            rows.push({ icon: '🚪', label: 'Akses', value: capitalize(props.access) });
        }
        if (props.capacity) {
            rows.push({ icon: '👥', label: 'Kapasitas', value: props.capacity });
        }
        if (props.isced_level) {
            rows.push({ icon: '📊', label: 'Level ISCED', value: props.isced_level });
        }
        if (props.health_facility_type) {
            rows.push({ icon: '⚕️', label: 'Tipe Fasilitas Kesehatan', value: props.health_facility_type });
        }
        if (props.health_facility_level) {
            rows.push({ icon: '🏥', label: 'Level Fasilitas', value: props.health_facility_level });
        }
        if (props.health_facility_bed) {
            rows.push({ icon: '🛏️', label: 'Jumlah Tempat Tidur', value: props.health_facility_bed });
        }
        if (props.staff_count_doctors) {
            rows.push({ icon: '👨‍⚕️', label: 'Jumlah Dokter', value: props.staff_count_doctors });
        }
        if (props.staff_count_nurses) {
            rows.push({ icon: '👩‍⚕️', label: 'Jumlah Perawat', value: props.staff_count_nurses });
        }
        if (props.status) {
            rows.push({ icon: '✅', label: 'Status', value: capitalize(props.status) });
        }
        if (props.osm_id) {
            rows.push({ icon: '🔗', label: 'OSM ID', value: String(props.osm_id) });
        }

        // If no meaningful rows, add a note
        if (rows.length === 0) {
            rows.push({ icon: 'ℹ️', label: 'Info', value: 'Tidak ada data tambahan tersedia' });
        }

        rows.forEach(row => {
            const rowEl = document.createElement('div');
            rowEl.className = 'popup-row';
            rowEl.innerHTML = `
                <span class="popup-row-icon">${row.icon}</span>
                <div class="popup-row-content">
                    <div class="popup-row-label">${row.label}</div>
                    <div class="popup-row-value">${row.value}</div>
                </div>
            `;
            body.appendChild(rowEl);
        });

        // Coords
        document.getElementById('popup-coords').textContent =
            `📍 ${coords[1].toFixed(6)}, ${coords[0].toFixed(6)}`;

        // Show panel
        document.getElementById('popup-panel').classList.remove('hidden');
    }

    function closePopup() {
        document.getElementById('popup-panel').classList.add('hidden');
        if (selectedMarkerEl) {
            selectedMarkerEl.classList.remove('selected', 'pulse');
            selectedMarkerEl = null;
        }
    }

    // ───────── FILTER ─────────
    function applyFilter(filter) {
        currentFilter = filter;
        let visibleCount = 0;

        allMarkers.forEach(({ marker, amenity }) => {
            if (filter === 'all' || amenity === filter) {
                marker.addTo(map);
                visibleCount++;
            } else {
                map.removeLayer(marker);
            }
        });

        document.getElementById('feature-count').textContent = visibleCount;

        // Update active button
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.filter === filter);
        });

        closePopup();
    }

    // ───────── UTILS ─────────
    function capitalize(str) {
        if (!str) return '';
        return str.charAt(0).toUpperCase() + str.slice(1);
    }

    // ───────── EVENT BINDINGS ─────────
    function bindEvents() {
        // Close popup
        document.getElementById('popup-close').addEventListener('click', closePopup);

        // Filter buttons
        document.querySelectorAll('.filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                applyFilter(btn.dataset.filter);
            });
        });

        // Legend toggle
        document.getElementById('legend-toggle').addEventListener('click', () => {
            document.getElementById('legend-panel').classList.toggle('collapsed');
        });

        // Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closePopup();
        });
    }

    // ───────── BOOT ─────────
    document.addEventListener('DOMContentLoaded', () => {
        initMap();
        bindEvents();
        loadData();
    });

})();
