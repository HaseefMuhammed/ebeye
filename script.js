const detectVideo = document.getElementById('video');
    const bgVideo = document.getElementById('bgVideo');
    const overlay = document.getElementById('overlay');
    const ctx = overlay.getContext && overlay.getContext('2d');
    const countEl = document.querySelector('.count');
    const msgEl = document.querySelector('.msg');
    const statVal = document.getElementById('statVal');
    const loading = document.getElementById('loading');
    const remoteAnim = document.getElementById('remoteAnim');
    const single = document.getElementById('single');
    const plus = document.getElementById('plus');
    const useCamBtn = document.getElementById('useCamBtn');

    let model = null;
    let lastCount = 0, playing = false;
    // detecting: true = person detection active, false = stopped
    let detecting = true;
    let remoteSeen = false;
    // Track if we're currently processing a frame to prevent overlap
    let processingFrame = false;
    // Track video source status
    let videoReady = false;

    // Ensure overlay matches video size
    function resizeOverlay() {
        // Overlay matches the visible background video size (or window if unavailable)
        const w = (bgVideo && bgVideo.videoWidth) ? bgVideo.videoWidth : window.innerWidth;
        const h = (bgVideo && bgVideo.videoHeight) ? bgVideo.videoHeight : window.innerHeight;
        overlay.width = w;
        overlay.height = h;
        overlay.style.width = '100%';
        overlay.style.height = '100%';
    }

    // Check if a video element is ready for detection
    function isVideoReady(video) {
        return video && video.readyState >= 2 && !video.paused && 
               video.videoWidth > 0 && video.videoHeight > 0;
    }

    // Try to load a local/background video first; fall back to camera if it can't play
    async function startMedia() {
        const candidate = 'eye.mp4';

        // Configure attributes for bgVideo and detectVideo
        if (bgVideo) { 
            bgVideo.muted = true; 
            bgVideo.loop = true; 
            bgVideo.playsInline = true;
            // Listen for video ready state
            bgVideo.addEventListener('playing', () => {
                if (isVideoReady(bgVideo)) videoReady = true;
            });
        }
        if (detectVideo) { 
            detectVideo.muted = true; 
            detectVideo.playsInline = true;
            // Listen for camera ready state
            detectVideo.addEventListener('playing', () => {
                if (isVideoReady(detectVideo)) videoReady = true;
            });
        }

        // First, try to play the visible background video on #bgVideo
        let bgPlayed = false;
        try {
            bgVideo.src = candidate;
            await bgVideo.play();
            console.log('Playing background video:', candidate);
            bgPlayed = true;
            useCamBtn.style.display = 'none';
        } catch (err) {
            console.warn('Background video failed to play or not found', err);
            bgPlayed = false;
        }

        // Attempt to start the camera for detection (but keep it hidden)
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
            detectVideo.srcObject = stream;
            await detectVideo.play();
            console.log('Camera stream started for detection (hidden)');
            msgEl.textContent = bgPlayed ? 'Using camera for detection; background visible' : 'Camera active';
            useCamBtn.style.display = 'none';
        } catch (camErr) {
            console.warn('Camera not available for detection', camErr);
            // If camera is not available and we have no background, notify user & show manual button
            if (!bgPlayed) {
                msgEl.textContent = 'Video not available. Click "Use Camera" to request permission.';
                useCamBtn.style.display = 'inline-block';
            }
        }
    }

    // Manual camera start (triggered by button)
    async function startCameraOnly() {
        useCamBtn.disabled = true;
        useCamBtn.textContent = 'Starting...';
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
            detectVideo.srcObject = stream;
            await detectVideo.play();
            msgEl.textContent = 'Camera active (hidden for detection)';
            useCamBtn.style.display = 'none';
            console.log('Camera started (manual)');
        } catch (err) {
            console.error('Manual camera start failed', err);
            msgEl.textContent = 'Camera access denied or unavailable.';
            useCamBtn.disabled = false;
            useCamBtn.textContent = 'Use Camera';
        }
    }

    // Draw detections on the overlay. srcVideo is the video used for detection; overlay maps to bgVideo display.
    function drawDetections(preds, srcVideo) {
        if (!ctx) return;
        resizeOverlay();
        ctx.clearRect(0,0,overlay.width, overlay.height);

        // Use srcVideo dimensions for scaling from detection bbox to overlay (which matches bgVideo display)
        const vw = (srcVideo && srcVideo.videoWidth) ? srcVideo.videoWidth : overlay.width;
        const vh = (srcVideo && srcVideo.videoHeight) ? srcVideo.videoHeight : overlay.height;
        const scaleX = overlay.width / vw;
        const scaleY = overlay.height / vh;

        preds.forEach(p => {
            const [x, y, w, h] = p.bbox;
            const drawX = x * scaleX;
            const drawY = y * scaleY;
            const drawW = w * scaleX;
            const drawH = h * scaleY;

            if (p.class === 'person' && p.score > 0.3) {
                ctx.strokeStyle = '#00ffd6';
                ctx.lineWidth = Math.max(2, Math.round(Math.min(drawW, drawH) * 0.02));
                ctx.strokeRect(drawX, drawY, drawW, drawH);
                ctx.fillStyle = 'rgba(0,255,214,0.08)';
                ctx.fillRect(drawX, drawY, drawW, drawH);
                ctx.fillStyle = '#00ffd6';
                ctx.font = '16px system-ui';
                ctx.fillText(`person ${(p.score*100|0)}%`, drawX + 6, drawY + 18);
            }

            if (p.class === 'remote' && p.score > 0.35) {
                ctx.strokeStyle = '#ffd166';
                ctx.lineWidth = 3;
                ctx.strokeRect(drawX, drawY, drawW, drawH);
                ctx.fillStyle = 'rgba(255,209,102,0.08)';
                ctx.fillRect(drawX, drawY, drawW, drawH);
                ctx.fillStyle = '#ffd166';
                ctx.font = '16px system-ui';
                ctx.fillText(`remote ${(p.score*100|0)}%`, drawX + 6, drawY + 18);
            }
        });
    }

    // Load the model
    async function loadModel() {
        model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
        loading.style.display = 'none';
        msgEl.textContent = 'Detecting...';
        // Set initial status
        updateStatus();
        detectLoop();
    }

    // Update the status display to show current detection state
    function updateStatus() {
        const status = detecting ? 'ON' : 'OFF';
        const color = detecting ? '#00ffd6' : '#ff4747';
        statVal.textContent = status;
        statVal.style.color = color;
    }

    // Play audio instantly if detection is active
    function playNow(audio) {
        if (!detecting) return; // Don't play if detection is off
        
        // If already playing, schedule the sound after current one ends
        if (playing) {
            audio.onended = () => {
                audio.currentTime = 0;
                audio.play().catch(() => {});
                audio.onended = () => {
                    playing = false;
                };
            };
            return;
        }

        // Play immediately if not playing
        playing = true;
        audio.currentTime = 0;
        audio.play().catch(() => {
            playing = false; // Reset if play fails
        });
        audio.onended = () => {
            playing = false;
        };
    }

    // Show the remote animation with current status (toggle z-index via class)
    function triggerRemoteAnimation(duration = 1600) {
        remoteAnim.classList.add('on');
        // Show current state in status
        updateStatus();
        // auto-hide after duration
        clearTimeout(remoteAnim._hideTimer);
        remoteAnim._hideTimer = setTimeout(() => remoteAnim.classList.remove('on'), duration);
    }

    // Main detection loop
    async function detectLoop() {
        if (!model || processingFrame) {
            requestAnimationFrame(detectLoop);
            return;
        }

        try {
            processingFrame = true;

            // Check video sources
            const camReady = isVideoReady(detectVideo);
            const bgReady = isVideoReady(bgVideo);
            
            // Use camera if available and ready, otherwise fallback to background video
            const srcVideo = camReady ? detectVideo : (bgReady ? bgVideo : null);
            
            if (!srcVideo) {
                console.warn('No valid video source ready');
                msgEl.textContent = 'Waiting for video...';
                processingFrame = false;
                requestAnimationFrame(detectLoop);
                return;
            }

            // Run detection with improved error checking
            const preds = await model.detect(srcVideo);
            if (!preds || !Array.isArray(preds)) {
                throw new Error('Invalid detection results');
            }

            // Process person detections with stricter threshold
            const people = preds.filter(p => p.class === 'person' && p.score > 0.35);
            const count = people.length;

            // Remote detection
            const remote = preds.find(p => p.class === 'remote' && p.score > 0.35);

            if (remote && !remoteSeen) {
                remoteSeen = true;
                // Toggle person detection state
                detecting = !detecting;
                console.log('Person detection:', detecting ? 'started' : 'stopped');
                
                // Show animation with updated status
                triggerRemoteAnimation(1600);
                
                // Reset count when turning detection back on
                if (detecting) {
                    lastCount = 0;
                }

                // Update status display
                updateStatus();
            } else if (!remote) {
                remoteSeen = false; // ready for next toggle
            }

            // Only process person detection when active
            if (detecting) {
                // Handle person count changes
                if (count !== lastCount) {
                    // Only play sounds for valid transitions
                    if (count > 0) { // Someone is present
                        if (lastCount === 0) {
                            // First person arrived
                            playNow(single);
                        } else if (count > lastCount) {
                            // Additional person arrived
                            playNow(plus);
                        }
                    }
                    // Update last known count
                    lastCount = count;
                    
                    // Update count display if needed
                    if (countEl) {
                        countEl.textContent = count || '?';
                    }
                }
            } else {
                // Reset count when detection is off
                lastCount = 0;
            }
        } catch (e) {
            console.error('Detection error:', e);
            msgEl.textContent = 'Detection error - retrying...';
        } finally {
            processingFrame = false;
        }

        // Schedule next frame
        requestAnimationFrame(detectLoop);
    }

    // Unlock audio on first interaction (mobile browsers)
    document.body.addEventListener('click', () => {
        document.body.removeEventListener('click', arguments.callee);
        msgEl.textContent = 'Audio ready!';
    }, { once: true });

    // Attach manual camera button handler
    useCamBtn.addEventListener('click', startCameraOnly);

    // Start media then model
    (async function init() {
        await startMedia();
        // Ensure overlay resized after metadata loads
        if (bgVideo) bgVideo.addEventListener('loadeddata', resizeOverlay);
        window.addEventListener('resize', resizeOverlay);
        await loadModel();
    })();