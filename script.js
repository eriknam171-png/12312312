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

  let currentPhotoBlob = null;
  let currentPhotoFile = null;
  let currentPhotoUrl = null;

  let locationText = 'Chưa có dữ liệu vị trí GPS';
  let clockTimer = null;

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
  // 1. ĐỊNH DẠNG THỜI GIAN & CẬP NHẬT LIVE
  // ==========================================
  function getFormattedDateTime(dateObj = new Date()) {
    const hours = String(dateObj.getHours()).padStart(2, '0');
    const minutes = String(dateObj.getMinutes()).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const year = dateObj.getFullYear();
    const dayOfWeek = DAYS_VI[dateObj.getDay()];

    return {
      timeStr: `${hours}:${minutes}`,
      dateStr: `${day}/${month}/${year}`,
      dayStr: dayOfWeek,
      fileStamp: `${year}${month}${day}_${hours}${minutes}${String(dateObj.getSeconds()).padStart(2, '0')}`
    };
  }

  function updateLiveClock() {
    const now = getFormattedDateTime();
    liveTimeEl.textContent = now.timeStr;
    liveDateEl.textContent = now.dateStr;
    liveDayEl.textContent = now.dayStr;
  }

  // ==========================================
  // 2. ĐỊNH VỊ GPS & DỊCH ĐỊA CHỈ (REVERSE GEOCODING)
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
  // 3. CHỌN ĐÚNG CẢM BIẾN CAMERA WIDE 1X IPHONE
  // ==========================================
  async function findBestRearWideCamera() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');

      if (videoInputs.length === 0) return null;

      // Trên iOS Safari, nhãn camera sau thường có dạng:
      // "Back Camera", "Back Dual Wide Camera", "Back Triple Camera", "Back Ultra Wide Camera", "Back Telephoto Camera"
      const rearCameras = videoInputs.filter((d) => {
        const label = (d.label || '').toLowerCase();
        return label.includes('back') || label.includes('rear') || label.includes('sau');
      });

      if (rearCameras.length === 0) return null;

      // Loại bỏ Ultra Wide (0.5x) và Telephoto (2x) để ưu tiên ống kính chính Wide 1x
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

  async function startCamera() {
    stopCurrentStream();
    showView(cameraView);

    try {
      // Bước 1: Mở stream ban đầu theo facingMode để Safari cấp nhãn thiết bị (labels)
      const initialConstraints = {
        audio: false,
        video: {
          facingMode: { ideal: currentFacingMode },
          width: { ideal: 4032 },
          height: { ideal: 3024 }
        }
      };

      // Nếu đã xác định được deviceId của cảm biến Wide 1x trước đó
      if (currentFacingMode === 'environment' && selectedRearDeviceId) {
        initialConstraints.video = {
          deviceId: { exact: selectedRearDeviceId },
          width: { ideal: 4032 },
          height: { ideal: 3024 }
        };
      }

      let stream = await navigator.mediaDevices.getUserMedia(initialConstraints);

      // Bước 2: Kiểm tra danh sách camera sau khi có quyền để khóa đúng ống kính Wide 1x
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

        // Chỉ hiển thị nhãn khi trình duyệt thực sự xác nhận được camera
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

      // Kiểm tra hỗ trợ đèn Flash (Torch) trên Safari iOS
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
  // 4. CHỤP ẢNH & ĐÓNG DẤU CANVAS PHONG CÁCH TIMEMARK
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

  async function capturePhoto() {
    if (isCapturing || !currentStream || videoEl.readyState < 2) return;
    isCapturing = true;

    // Hiệu ứng nháy màn trập
    shutterFlashEffect.classList.add('active');
    setTimeout(() => shutterFlashEffect.classList.remove('active'), 140);

    try {
      const srcWidth = videoEl.videoWidth;
      const srcHeight = videoEl.videoHeight;

      canvasEl.width = srcWidth;
      canvasEl.height = srcHeight;
      const ctx = canvasEl.getContext('2d');

      // Vẽ khung hình gốc từ cảm biến (lật ngược nếu là camera trước)
      ctx.save();
      if (currentFacingMode === 'user') {
        ctx.translate(srcWidth, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(videoEl, 0, 0, srcWidth, srcHeight);
      ctx.restore();

      // Đóng dấu thông tin lên ảnh
      renderTimemarkStamp(ctx, srcWidth, srcHeight);

      // Xuất Blob JPEG chất lượng cao (0.95)
      const blob = await new Promise((resolve) => {
        canvasEl.toBlob((b) => resolve(b), 'image/jpeg', 0.95);
      });

      if (!blob) throw new Error('Không thể tạo dữ liệu ảnh.');

      if (currentPhotoUrl) {
        URL.revokeObjectURL(currentPhotoUrl);
      }

      const stampInfo = getFormattedDateTime();
      const fileName = `IMG_${stampInfo.fileStamp}.jpg`;

      currentPhotoBlob = blob;
      currentPhotoFile = new File([blob], fileName, { type: 'image/jpeg' });
      currentPhotoUrl = URL.createObjectURL(blob);

      previewImageEl.src = currentPhotoUrl;
      showView(previewView);
    } catch (err) {
      alert('Có lỗi khi chụp ảnh, vui lòng thử lại.');
    } finally {
      isCapturing = false;
    }
  }

  function renderTimemarkStamp(ctx, width, height) {
    const now = getFormattedDateTime();
    const minEdge = Math.min(width, height);
    const scale = minEdge / 1080; // Tỷ lệ chuẩn hóa theo độ phân giải thực tế của ảnh

    const margin = Math.round(36 * scale);

    // Lớp gradient tối nhẹ ở đáy ảnh để chữ trắng luôn nổi bật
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

    // Vẽ dòng địa điểm từ dưới lên
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';

    locationLines.forEach((line, index) => {
      const yPos = height - margin - (locationLines.length - 1 - index) * lineHeight;
      ctx.fillText(line, margin, yPos);
    });

    // Vẽ Giờ chụp (HH:MM) lớn
    const timeBottomY = height - margin - locationBlockHeight - Math.round(14 * scale);
    const timeFontSize = Math.round(84 * scale);
    ctx.font = `700 ${timeFontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(now.timeStr, margin, timeBottomY);

    const timeWidth = ctx.measureText(now.timeStr).width;

    // Vẽ thanh dọc màu cam ngăn cách
    const barX = margin + timeWidth + Math.round(18 * scale);
    const barW = Math.round(6 * scale);
    const barH = Math.round(66 * scale);
    const barY = timeBottomY - barH - Math.round(8 * scale);

    ctx.fillStyle = '#f59e0b';
    drawRoundedRect(ctx, barX, barY, barW, barH, Math.round(3 * scale));
    ctx.fill();

    // Vẽ Ngày/Tháng/Năm & Thứ trong tuần bên cạnh thanh cam
    const dateX = barX + barW + Math.round(16 * scale);
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(27 * scale)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillText(now.dateStr, dateX, barY + Math.round(2 * scale));
    ctx.fillText(now.dayStr, dateX, barY + Math.round(36 * scale));

    ctx.restore();
  }

  // ==========================================
  // 5. LƯU ẢNH & CHIA SẺ QUA IOS SHARE SHEET
  // ==========================================
  function savePhoto() {
    if (!currentPhotoUrl || !currentPhotoFile) return;

    const link = document.createElement('a');
    link.href = currentPhotoUrl;
    link.download = currentPhotoFile.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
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
        // Người dùng bấm Hủy trên Share Sheet thì không báo lỗi
        if (err && err.name === 'AbortError') return;
      }
    }

    // Phương án dự phòng nếu trình duyệt không hỗ trợ chia sẻ file trực tiếp
    savePhoto();
    alert('Trình duyệt không hỗ trợ chia sẻ trực tiếp. Ảnh đã được tải về máy.');
  }

  // ==========================================
  // 6. ĐIỀU HƯỚNG & QUẢN LÝ TÀI NGUYÊN SAFARI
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

  btnRetake.addEventListener('click', () => {
    showView(cameraView);
  });

  btnSave.addEventListener('click', savePhoto);
  btnShare.addEventListener('click', sharePhoto);
  btnRetry.addEventListener('click', startCamera);

  // Tự giải phóng camera khi ẩn tab/thoát ứng dụng trên iOS và mở lại khi quay về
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
  clockTimer = setInterval(updateLiveClock, 1000);
  initGeolocation();
  startCamera();
})();
