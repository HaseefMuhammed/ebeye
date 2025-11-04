// Cache name with version
const CACHE_NAME = 'remote-detect-v1';

// Files to cache
const FILES_TO_CACHE = [
    './',
    './index.html',
    './test-pwa.html',
    './manifest.json',
    './logo (1).png',
    './eye.mp4',
    './single.mp3',
    './plus.mp3'
];

// Install event - cache files
self.addEventListener('install', (evt) => {
    evt.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            // Cache files individually to handle failures gracefully
            const cachePromises = FILES_TO_CACHE.map(async (file) => {
                try {
                    await cache.add(file);
                } catch (error) {
                    console.warn(`Failed to cache ${file}:`, error);
                }
            });
            await Promise.all(cachePromises);
        })
    );
    self.skipWaiting();
});

// Activate event - clean old caches
self.addEventListener('activate', (evt) => {
    evt.waitUntil(
        caches.keys().then((keyList) => {
            return Promise.all(keyList.map((key) => {
                if (key !== CACHE_NAME) {
                    return caches.delete(key);
                }
            }));
        })
    );
    self.clients.claim();
});

// Fetch event - serve from cache, fall back to network
self.addEventListener('fetch', (evt) => {
    evt.respondWith(
        caches.match(evt.request).then((response) => {
            return response || fetch(evt.request);
        })
    );
});