(() => {
  'use strict';

  // DOM Elements
  const cameraView = document.getElementById('camera-view');
  const previewView = document.getElementById('preview-view');
  const errorView = document.getElementById('error-view');
  const errorMessageEl = document.getElementById('error-message');

  const videoEl = document.getElementById('camera-video');
  const canvasEl = document.getElementById('photo-canvas');
  const previewImageEl = document.getElementById('preview-image');
  const statusToastEl = document.getElementById('status-toast');

  const btnCapture = document.getElementById('btn-capture');
  const btnSwitchCamera = document.getElementById('btn-switch-camera');
  const btnFlash = document.getElementById('btn-flash');
  const flashStatusText = document.getElementById('flash-status-text');
  const cameraBadge = document.getElementById('camera-badge');
  const shutterFlashEffect = document.getElementById('shutter-flash-effect');

  const btnRetake = document.getElementById('btn-retake');
  const btnSave = document.getElementById('btn-save');
  const btnShare = document.getElementById('btn-share');
  const btnRetry = document.getElementById('btn-retry');

  // Live overlay elements
  const liveTimeEl = document.getElementById('live-time');
  const liveDateEl = document.getElementById('live-date');
  const liveDayEl = document.getElementById('live-day');
  const liveLocationEl = document.getElementById('live-location');

  // App State
  let currentStream = null;
  let currentFacingMode = 'environment'; // Mặc định camera sau
  let selectedRearDeviceId = null;
  let isTorchOn = false;
  let isCapturing = false;
  let isStreamReady = false;

  let currentPhotoBlob = null;
  let currentPhotoFile = null;
  let currentPhotoUrl = null;
  let shotCounter = 0;

  let locationText = 'Chưa có dữ liệu vị trí GPS';
  let toastTimer = null;

  const DAYS_VI = [
    'Chủ Nhật',
    'Thứ Hai',
    'Thứ Ba',
    'Thứ Tư',
    'Thứ Năm',
    'Thứ Sáu',
    'Thứ Bảy'
  ];

  // ==========================================
  // 1. HIỂN THỊ THÔNG BÁO NHANH (TOAST)
  // ==========================================
  function showToast(message, duration = 1800) {
    if (!statusToastEl) return;
    statusToastEl.textContent = message;
    statusToastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      statusToastEl.classList.add('hidden');
    }, duration);
  }

  // ==========================================
  // 2. ĐỊNH DẠNG THỜI GIAN & CẬP NHẬT LIVE
  // ==========================================
  function getFormattedDateTime(dateObj = new Date()) {
    const hours = String(dateObj.getHours()).padStart(2, '0');
    const minutes = String(dateObj.getMinutes()).padStart(2, '0');
    const seconds = String(dateObj.getSeconds()).padStart(2, '0');
    const millis = String(dateObj.getMilliseconds()).padStart(3, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const year = dateObj.getFullYear();
    const dayOfWeek = DAYS_VI[dateObj.getDay()];

    return {
      timeStr: `${hours}:${minutes}`,
      dateStr: `${day}/${month}/${year}`,
      dayStr: dayOfWeek,
      fileStamp: `${year}${month}${day}_${hours}${minutes}${seconds}_${millis}`
    };
  }

  function updateLiveClock() {
    const now = getFormattedDateTime();
    liveTimeEl.textContent = now.timeStr;
    liveDateEl.textContent = now.dateStr;
    liveDayEl.textContent = now.dayStr;
  }

  // ==========================================
  // 3. ĐỊNH VỊ GPS & DỊCH ĐỊA CHỈ
  // ==========================================
  function initGeolocation() {
    if (!('geolocation' in navigator)) {
      locationText = 'Thiết bị không hỗ trợ GPS';
      liveLocationEl.textContent = locationText;
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        const coordFallback = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
        locationText = coordFallback;
        liveLocationEl.textContent = locationText;

        try {
          const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&accept-language=vi`;
          const response = await fetch(url);
          if (!response.ok) return;
          const data = await response.json();
          if (data && data.address) {
            const addr = data.address;
            const ward = addr.suburb || addr.quarter || addr.village || addr.town || '';
            const district = addr.city_district || addr.county || '';
            const city = addr.city || addr.state || addr.province || '';
            const parts = [ward, district, city].filter(Boolean);
            if (parts.length > 0) {
              locationText = parts.join(', ');
              liveLocationEl.textContent = locationText;
            }
          }
        } catch (_) {
          // Giữ nguyên tọa độ GPS nếu mất mạng
        }
      },
      () => {
        locationText = 'Không có quyền truy cập vị trí';
        liveLocationEl.textContent = locationText;
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000
      }
    );
  }

  // ==========================================
  // 4. CHỌN ĐÚNG CẢM BIẾN CAMERA WIDE 1X IPHONE
  // ==========================================
  async function findBestRearWideCamera() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');

      if (videoInputs.length === 0) return null;

      const rearCameras = videoInputs.filter((d) => {
        const label = (d.label || '').toLowerCase();
        return label.includes('back') || label.includes('rear') || label.includes('sau');
      });

      if (rearCameras.length === 0) return null;

      const mainWide = rearCameras.find((d) => {
        const label = (d.label || '').toLowerCase();
        const isUltraWide = label.includes('ultra');
        const isTele = label.includes('tele');
        return !isUltraWide && !isTele && (label.includes('wide') || label.includes('back camera'));
      });

      return mainWide || rearCameras[0];
    } catch (_) {
      return null;
    }
  }

  function stopCurrentStream() {
    isStreamReady = false;
    if (currentStream) {
      currentStream.getTracks().forEach((track) => track.stop());
      currentStream = null;
    }
    isTorchOn = false;
    updateFlashUI(false);
  }

  function updateFlashUI(supported) {
    if (!supported || currentFacingMode !== 'environment') {
      btnFlash.classList.add('hidden');
      btnFlash.classList.remove('active-flash');
      flashStatusText.textContent = 'Tắt';
      return;
    }
    btnFlash.classList.remove('hidden');
    if (isTorchOn) {
      btnFlash.classList.add('active-flash');
      flashStatusText.textContent = 'Bật';
    } else {
      btnFlash.classList.remove('active-flash');
      flashStatusText.textContent = 'Tắt';
    }
  }

  async function ensureCameraActive() {
    if (currentStream && currentStream.active && videoEl.srcObject === currentStream) {
      if (videoEl.paused) {
        await videoEl.play().catch(() => {});
      }
      if (videoEl.readyState >= 2) {
        isStreamReady = true;
      }
      return;
    }
    await startCamera();
  }

  async function startCamera() {
    stopCurrentStream();
    showView(cameraView);

    try {
      const initialConstraints = {
        audio: false,
        video: {
          facingMode: { ideal: currentFacingMode },
          width: { ideal: 4032 },
          height: { ideal: 3024 }
        }
      };

      if (currentFacingMode === 'environment' && selectedRearDeviceId) {
        initialConstraints.video = {
          deviceId: { exact: selectedRearDeviceId },
          width: { ideal: 4032 },
          height: { ideal: 3024 }
        };
      }

      let stream = await navigator.mediaDevices.getUserMedia(initialConstraints);

      if (currentFacingMode === 'environment' && !selectedRearDeviceId) {
        const bestWide = await findBestRearWideCamera();
        const currentTrack = stream.getVideoTracks()[0];
        const currentSettings = currentTrack ? currentTrack.getSettings() : {};

        if (bestWide && bestWide.deviceId && bestWide.deviceId !== currentSettings.deviceId) {
          stream.getTracks().forEach((t) => t.stop());
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              deviceId: { exact: bestWide.deviceId },
              width: { ideal: 4032 },
              height: { ideal: 3024 }
            }
          });
          selectedRearDeviceId = bestWide.deviceId;
        } else if (currentSettings.deviceId) {
          selectedRearDeviceId = currentSettings.deviceId;
        }

        const activeLabel = (stream.getVideoTracks()[0]?.label || '').toLowerCase();
        if (activeLabel.includes('wide') && !activeLabel.includes('ultra')) {
          cameraBadge.textContent = 'Wide 1x';
        } else if (activeLabel.includes('back') || activeLabel.includes('rear')) {
          cameraBadge.textContent = 'Camera sau';
        } else {
          cameraBadge.textContent = 'Camera';
        }
      } else if (currentFacingMode === 'user') {
        cameraBadge.textContent = 'Camera trước';
      }

      currentStream = stream;
      videoEl.srcObject = stream;

      if (currentFacingMode === 'user') {
        videoEl.classList.add('mirrored');
      } else {
        videoEl.classList.remove('mirrored');
      }

      await videoEl.play();
      isStreamReady = true;

      const videoTrack = stream.getVideoTracks()[0];
      const capabilities = videoTrack && videoTrack.getCapabilities ? videoTrack.getCapabilities() : {};
      updateFlashUI(Boolean(capabilities.torch));
    } catch (err) {
      handleCameraError(err);
    }
  }

  function handleCameraError(err) {
    let msg = 'Không thể khởi động camera. Vui lòng kiểm tra quyền truy cập trong Cài đặt > Safari > Camera.';
    if (err && err.name === 'NotAllowedError') {
      msg = 'Bạn đã từ chối quyền Camera. Hãy mở Cài đặt iPhone > Safari > Camera và chọn "Cho phép", sau đó nhấn Thử lại.';
    } else if (err && err.name === 'NotFoundError') {
      msg = 'Không tìm thấy cảm biến camera khả dụng trên thiết bị này.';
    } else if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') {
      msg = 'Trình duyệt iOS yêu cầu kết nối bảo mật HTTPS để mở Camera.';
    }
    errorMessageEl.textContent = msg;
    showView(errorView);
  }

  async function toggleFlash() {
    if (!currentStream || currentFacingMode !== 'environment') return;
    const videoTrack = currentStream.getVideoTracks()[0];
    if (!videoTrack) return;

    try {
      const nextState = !isTorchOn;
      await videoTrack.applyConstraints({
        advanced: [{ torch: nextState }]
      });
      isTorchOn = nextState;
      updateFlashUI(true);
    } catch (_) {
      updateFlashUI(false);
    }
  }

  // ==========================================
  // 5. CHỤP ẢNH, ĐÓNG DẤU & TỰ ĐỘNG LƯU LIÊN TỤC
  // ==========================================
  function drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function wrapTextLines(ctx, text, maxWidth) {
    const words = text.split(' ');
    const lines = [];
    let currentLine = words[0] || '';

    for (let i = 1; i < words.length; i++) {
      const word = words[i];
      const width = ctx.measureText(`${currentLine} ${word}`).width;
      if (width < maxWidth) {
        currentLine += ` ${word}`;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) lines.push(currentLine);
    return lines;
  }

  function triggerDownload(url, fileName) {
    if (!url || !fileName) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  async function capturePhoto() {
    if (isCapturing) return;
    await ensureCameraActive();
    if (!currentStream || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) return;

    isCapturing = true;
    btnCapture.disabled = true;

    // Hiệu ứng nháy màn trập
    shutterFlashEffect.classList.add('active');
    setTimeout(() => shutterFlashEffect.classList.remove('active'), 140);

    try {
      const srcWidth = videoEl.videoWidth;
      const srcHeight = videoEl.videoHeight;

      canvasEl.width = srcWidth;
      canvasEl.height = srcHeight;
      const ctx = canvasEl.getContext('2d');

      ctx.save();
      if (currentFacingMode === 'user') {
        ctx.translate(srcWidth, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(videoEl, 0, 0, srcWidth, srcHeight);
      ctx.restore();

      renderTimemarkStamp(ctx, srcWidth, srcHeight);

      const blob = await new Promise((resolve) => {
        canvasEl.toBlob((b) => resolve(b), 'image/jpeg', 0.95);
      });

      if (!blob) throw new Error('Không thể tạo dữ liệu ảnh.');

      if (currentPhotoUrl) {
        URL.revokeObjectURL(currentPhotoUrl);
      }

      shotCounter += 1;
      const stampInfo = getFormattedDateTime();
      const fileName = `IMG_${stampInfo.fileStamp}_${shotCounter}.jpg`;

      currentPhotoBlob = blob;
      currentPhotoFile = new File([blob], fileName, { type: 'image/jpeg' });
      currentPhotoUrl = URL.createObjectURL(blob);

      // 1. Tự động lưu ảnh ngay khi chụp xong (không bắt bấm nút lưu)
      triggerDownload(currentPhotoUrl, fileName);

      // 2. Quay lại khung hình camera sẵn sàng chụp liên tục tấm tiếp theo
      showView(cameraView);
      await ensureCameraActive();
      showToast(`Đã lưu ảnh #${shotCounter} — Sẵn sàng chụp tiếp`);
    } catch (err) {
      showToast('Có lỗi khi chụp ảnh, thử lại nhé', 2200);
    } finally {
      isCapturing = false;
      btnCapture.disabled = false;
    }
  }

  function renderTimemarkStamp(ctx, width, height) {
    const now = getFormattedDateTime();
    const minEdge = Math.min(width, height);
    const scale = minEdge / 1080;

    const margin = Math.round(36 * scale);

    const gradHeight = Math.round(260 * scale);
    const gradient = ctx.createLinearGradient(0, height - gradHeight, 0, height);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, height - gradHeight, width, gradHeight);

    // --- GÓC DƯỚI BÊN PHẢI: BADGE WATERMARK ---
    const badgeW = Math.round(215 * scale);
    const badgeH = Math.round(74 * scale);
    const badgeX = width - margin - badgeW;
    const badgeY = height - margin - badgeH;

    ctx.save();
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, Math.round(12 * scale));
    ctx.fillStyle = 'rgba(22, 163, 74, 0.9)';
    ctx.fill();

    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#fde047';
    ctx.font = `800 ${Math.round(28 * scale)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillText('Timemark', badgeX + badgeW - Math.round(16 * scale), badgeY + Math.round(11 * scale));

    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(19 * scale)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillText('100% Chân thực', badgeX + badgeW - Math.round(16 * scale), badgeY + Math.round(43 * scale));
    ctx.restore();

    // --- GÓC DƯỚI BÊN TRÁI: GIỜ, NGÀY, THỨ & ĐỊA ĐIỂM ---
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = Math.round(8 * scale);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.round(2 * scale);

    const maxLeftWidth = badgeX - margin - Math.round(20 * scale);
    ctx.font = `500 ${Math.round(26 * scale)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    const locationLines = wrapTextLines(ctx, locationText, maxLeftWidth);
    const lineHeight = Math.round(34 * scale);
    const locationBlockHeight = locationLines.length * lineHeight;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';

    locationLines.forEach((line, index) => {
      const yPos = height - margin - (locationLines.length - 1 - index) * lineHeight;
      ctx.fillText(line, margin, yPos);
    });

    const timeBottomY = height - margin - locationBlockHeight - Math.round(14 * scale);
    const timeFontSize = Math.round(84 * scale);
    ctx.font = `700 ${timeFontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(now.timeStr, margin, timeBottomY);

    const timeWidth = ctx.measureText(now.timeStr).width;

    const barX = margin + timeWidth + Math.round(18 * scale);
    const barW = Math.round(6 * scale);
    const barH = Math.round(66 * scale);
    const barY = timeBottomY - barH - Math.round(8 * scale);

    ctx.fillStyle = '#f59e0b';
    drawRoundedRect(ctx, barX, barY, barW, barH, Math.round(3 * scale));
    ctx.fill();

    const dateX = barX + barW + Math.round(16 * scale);
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(27 * scale)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillText(now.dateStr, dateX, barY + Math.round(2 * scale));
    ctx.fillText(now.dayStr, dateX, barY + Math.round(36 * scale));

    ctx.restore();
  }

  // ==========================================
  // 6. LƯU LẠI / CHIA SẺ QUA IOS SHARE SHEET
  // ==========================================
  function savePhoto() {
    if (!currentPhotoUrl || !currentPhotoFile) return;
    triggerDownload(currentPhotoUrl, currentPhotoFile.name);
    showToast('Đã lưu lại ảnh');
  }

  async function sharePhoto() {
    if (!currentPhotoFile) return;

    if (navigator.canShare && navigator.canShare({ files: [currentPhotoFile] })) {
      try {
        await navigator.share({
          files: [currentPhotoFile],
          title: 'Ảnh chụp Timemark'
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    savePhoto();
    showToast('Đã tải ảnh xuống máy');
  }

  // ==========================================
  // 7. ĐIỀU HƯỚNG & QUẢN LÝ TÀI NGUYÊN SAFARI
  // ==========================================
  function showView(targetView) {
    [cameraView, previewView, errorView].forEach((v) => v.classList.remove('active'));
    targetView.classList.add('active');
  }

  btnCapture.addEventListener('click', capturePhoto);

  btnSwitchCamera.addEventListener('click', () => {
    currentFacingMode = currentFacingMode === 'environment' ? 'user' : 'environment';
    startCamera();
  });

  btnFlash.addEventListener('click', toggleFlash);

  btnRetake.addEventListener('click', async () => {
    showView(cameraView);
    await ensureCameraActive();
  });

  btnSave.addEventListener('click', savePhoto);
  btnShare.addEventListener('click', sharePhoto);
  btnRetry.addEventListener('click', startCamera);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopCurrentStream();
    } else if (cameraView.classList.contains('active')) {
      startCamera();
    }
  });

  window.addEventListener('pagehide', stopCurrentStream);

  // Khởi chạy ứng dụng ngay khi tải trang
  updateLiveClock();
  setInterval(updateLiveClock, 1000);
  initGeolocation();
  startCamera();
})();
