// Firebase設定
const firebaseConfig = {
    apiKey: "AIzaSyBBNxYD46f-HPoeHo0JlBqIDiZs8_E7l_k",
    authDomain: "shift-app-956a0.firebaseapp.com",
    databaseURL: "https://shift-app-956a0-default-rtdb.firebaseio.com",
    projectId: "shift-app-956a0",
    storageBucket: "shift-app-956a0.firebasestorage.app",
    messagingSenderId: "81668991091",
    appId: "1:81668991091:web:ccac553daf21cd3e15e206",
    measurementId: "G-002NDWGWGL"
};

// Firebase初期化
firebase.initializeApp(firebaseConfig);
const database = firebase.database();
// ==========================================
// 認証機能コード（従業員番号対応版）
// ==========================================

// Firebase Auth の初期化（firebase.initializeApp の後に追加）
const auth = firebase.auth();

// セッション永続性をSESSIONに設定（タブ/ブラウザを閉じたらログアウト）
auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);

// 現在のユーザー情報を保持
let currentUser = null;
// users/{uid} の内容（displayName, staffId, employeeName）。ログイン確定時に入れ、ログアウトで消す
let currentUserData = null;

// ==========================================
// テーマ（ライト/ダーク）。初期適用は index.html の <head> インラインスクリプトが行う
// ==========================================
const THEME_KEY = 'shiftApp.theme';
const THEME_COLORS = { dark: '#0f172a', light: '#f1f5f9' };

function getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function applyTheme(theme, persist) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[t]);
    const label = t === 'light' ? 'ダークモードに切替' : 'ライトモードに切替';
    document.querySelectorAll('.theme-toggle').forEach(btn => {
        btn.textContent = t === 'light' ? '🌙' : '☀️';
        btn.setAttribute('aria-label', label);
        btn.title = label;
    });
    if (persist) {
        try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* プライベートモード等 */ }
    }
}

function toggleTheme() {
    applyTheme(getTheme() === 'light' ? 'dark' : 'light', true);
}

// ==========================================
// この端末に従業員番号だけを記憶（パスワードは記憶しない）
// ==========================================
const LAST_STAFF_ID_KEY = 'shiftApp.lastStaffId';

function readLastStaffId() {
    try {
        const v = localStorage.getItem(LAST_STAFF_ID_KEY) || '';
        return /^[0-9]{3}$/.test(v) ? v : null;
    } catch (e) {
        return null;
    }
}

function saveLastStaffId(staffId) {
    try { localStorage.setItem(LAST_STAFF_ID_KEY, staffId); } catch (e) { /* noop */ }
}

function clearLastStaffId() {
    try { localStorage.removeItem(LAST_STAFF_ID_KEY); } catch (e) { /* noop */ }
}

// 記憶した番号をログイン欄に反映し、「番号を消す」リンクの表示を切り替える
function applyRememberedStaffId() {
    const input = document.getElementById('loginStaffId');
    const link = document.getElementById('forgetStaffId');
    if (!input) return;
    const remembered = readLastStaffId();
    if (remembered) {
        if (!input.value) input.value = remembered;
        if (link) link.style.display = 'inline';
    } else if (link) {
        link.style.display = 'none';
    }
}

// パスワード欄の表示状態を初期（非表示）に戻す
function resetPasswordVisibility() {
    document.querySelectorAll('.pw-toggle').forEach(btn => {
        const input = document.getElementById(btn.dataset.target);
        if (input) input.type = 'password';
        btn.textContent = '👁';
        btn.setAttribute('aria-label', 'パスワードを表示');
        btn.setAttribute('aria-pressed', 'false');
    });
}

// ==========================================
// 自動ログアウトの理由をログイン画面に表示するための受け渡し
// ==========================================
const LOGOUT_REASON_KEY = 'shiftApp.logoutReason';
const LOGOUT_REASON_MESSAGES = {
    idle: '30分以上操作がなかったため、自動的にログアウトしました。'
};

function setLogoutReason(reason) {
    try { sessionStorage.setItem(LOGOUT_REASON_KEY, reason); } catch (e) { /* noop */ }
}

function consumeLogoutReason() {
    try {
        const r = sessionStorage.getItem(LOGOUT_REASON_KEY);
        sessionStorage.removeItem(LOGOUT_REASON_KEY);
        return r;
    } catch (e) {
        return null;
    }
}

function showAuthInfo(message) {
    const el = document.getElementById('authInfo');
    if (!el) return;
    if (!message) {
        el.textContent = '';
        el.classList.remove('show');
        return;
    }
    el.textContent = message;
    el.classList.add('show');
}

// ==========================================
// 最終ログインの記録（users/{uid}/lastLoginAt, lastLoginPrev）
// ==========================================
// onAuthStateChanged はリロードでも発火するため、このタブで最初の1回だけ記録する。
// sessionStorage はタブを閉じると消えるので、次回ログインでは再び記録される（SESSION 永続性と整合）。
const LOGIN_RECORDED_KEY = 'shiftApp.loginRecorded';

function recordLastLogin(userRef, userData) {
    let alreadyRecorded = false;
    try { alreadyRecorded = sessionStorage.getItem(LOGIN_RECORDED_KEY) === '1'; } catch (e) { /* noop */ }

    if (alreadyRecorded) {
        // リロード: 今回分は既に lastLoginAt に入っているので、前回分 lastLoginPrev を表示
        renderLastLoginInfo(userData.lastLoginPrev || null);
        return;
    }

    const prev = userData.lastLoginAt || null;
    const payload = { lastLoginAt: new Date().toISOString() };
    if (prev) payload.lastLoginPrev = prev;
    userRef.update(payload)
        .then(() => { try { sessionStorage.setItem(LOGIN_RECORDED_KEY, '1'); } catch (e) { /* noop */ } })
        .catch(err => console.error('最終ログインの記録に失敗:', err));
    renderLastLoginInfo(prev);
}

function clearLoginRecorded() {
    try { sessionStorage.removeItem(LOGIN_RECORDED_KEY); } catch (e) { /* noop */ }
}

// このタブでまだログイン記録が無ければ「本当のログイン」（リロード・PWA復帰ではない）
function isFreshLoginSession() {
    try { return sessionStorage.getItem(LOGIN_RECORDED_KEY) !== '1'; } catch (e) { return true; }
}

function renderLastLoginInfo(prevIso) {
    const el = document.getElementById('lastLoginInfo');
    if (!el) return;
    // 機能追加前から使っている人も初回は記録が無いので「初回」とは言い切らない
    el.textContent = '前回ログイン: ' + (prevIso ? formatDateTime(prevIso) : '記録なし');
    el.style.display = '';
}

// 管理者向け: 登録済みユーザーの最終ログイン一覧（最終ログイン順）
function renderUserLoginList(users) {
    const wrap = document.createElement('div');
    wrap.className = 'user-login-list';
    const sorted = [...users].sort((a, b) => (b.lastLoginAt || '').localeCompare(a.lastLoginAt || ''));
    let html = `<h4 class="user-login-list-title">👥 登録済みユーザー（最終ログイン順・${sorted.length}名）</h4>`;
    if (!sorted.length) {
        wrap.innerHTML = html + '<p class="user-login-empty">登録済みユーザーなし</p>';
        return wrap;
    }
    const now = Date.now();
    const esc = (v) => String(v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    html += sorted.map(u => {
        let when = '記録なし', ago = '', cls = 'never';
        if (u.lastLoginAt) {
            const days = Math.floor((now - new Date(u.lastLoginAt).getTime()) / 86400000);
            when = formatDateTime(u.lastLoginAt);
            ago = days <= 0 ? '今日' : days === 1 ? '昨日' : `${days}日前`;
            cls = days >= 30 ? 'stale' : days >= 7 ? 'warn' : 'recent';
        }
        return `<div class="user-login-row ${cls}"><span class="user-login-name">${esc(u.displayName || '不明')}</span><span class="user-login-id">#${esc(u.staffId || '---')}</span><span class="user-login-when">${when}</span><span class="user-login-ago">${ago}</span></div>`;
    }).join('');
    wrap.innerHTML = html;
    return wrap;
}

// ログイン後に自動で管理者モードで開始する従業員番号のリスト
// ※ 販売記録アルバムのルール（firebase_rules.json の salesPhoto* 3キー）は、この番号を
//    '392@staff.local' として直書きしている。店長が代わるときはルール側も直して再デプロイすること。
const AUTO_ADMIN_STAFF_IDS = ['392'];

// 人件費タブ（売上入力・人件費率・時給設定）を使える従業員番号。店長と、その担当者。
// ここに載せた人は PIN なしで管理者モードで始まるが、販売記録アルバムの管理と通知は店長だけのまま。
// ※ firebase_rules.json の wages と dailySales にも同じ番号を直書きしている。変える時はルールも直して再デプロイすること。
const LABOR_COST_STAFF_IDS = ['392', '260'];

// 予約情報（予約商品・お知らせ／お客様のご予約と予約票の写真）を見られる従業員番号と、書ける従業員番号。
// 見られるのは篠原(392)・橋本(260)・関口(062)の3名だけ。書けるのは篠原・橋本の2名だけ。
// ※ firebase_rules.json の reservationItems / reservationOrders / reservationPhotos にも同じ番号を直書きしている。
//    変える時はルールも直して再デプロイすること。
const RESERVATION_VIEWER_STAFF_IDS = ['392', '260', '062'];
const RESERVATION_EDITOR_STAFF_IDS = ['392', '260'];

// 従業員番号をメールアドレスに変換
function staffIdToEmail(staffId) {
    return staffId + '@staff.local';
}

// パスワードを6文字以上に変換
function convertPassword(password) {
    return password + 'pw';
}

// 承認状態リスナーの参照を保持
let pendingStatusListener = null;
let pendingStatusListenerRef = null;

// データリスナーが設定済みかどうか
let dataListenersAttached = false;

// 全画面を非表示にするヘルパー
function hideAllScreens() {
    const boot = document.getElementById('bootScreen');
    if (boot) boot.classList.add('hide');
    document.getElementById('authContainer').classList.remove('show');
    document.getElementById('pendingContainer').classList.remove('show');
    document.getElementById('appContainer').classList.add('hidden');
    document.getElementById('logoutBtnContainer').style.display = 'none';
}

// 承認待ち画面を表示
function showPendingScreen(status) {
    hideAllScreens();
    const container = document.getElementById('pendingContainer');
    const box = document.getElementById('pendingBox');
    const title = document.getElementById('pendingTitle');
    const message = document.getElementById('pendingMessage');

    if (status === 'rejected') {
        box.classList.add('rejected');
        title.textContent = '登録が却下されました';
        message.textContent = '管理者により登録が却下されました。詳細は管理者にお問い合わせください。';
    } else {
        box.classList.remove('rejected');
        title.textContent = '承認待ち';
        message.innerHTML = 'アカウント登録が完了しました。<br>管理者の承認をお待ちください。<br>承認されると自動的にアプリが利用可能になります。';
    }
    container.classList.add('show');
}

// 認証状態の監視
auth.onAuthStateChanged((user) => {
    // 前回のリスナーを解除（compat SDK の on() はコールバック自身を返すため off() で解除する）
    if (pendingStatusListener && pendingStatusListenerRef) {
        pendingStatusListenerRef.off('value', pendingStatusListener);
    }
    pendingStatusListener = null;
    pendingStatusListenerRef = null;

    if (user) {
        // セッション復元（リロード・PWA再起動・タブ復元）時も最終操作からの経過を検査する
        if (isSessionExpired()) {
            console.log('自動ログアウト（セッション復元時に経過時間オーバー）');
            clearLastActive();
            setLogoutReason('idle');
            auth.signOut();
            return;
        }

        // ログイン済み
        currentUser = user;
        console.log('ログイン済み:', user.email);

        // ユーザーの承認状態を確認
        const userRef = database.ref('users/' + user.uid);
        userRef.once('value', (snapshot) => {
            if (!snapshot.exists()) {
                // 新規ユーザーの場合、データベースに登録（フォールバック）
                const staffId = user.email.split('@')[0];
                userRef.set({
                    staffId: staffId,
                    displayName: user.displayName || '従業員' + staffId,
                    createdAt: new Date().toISOString(),
                    status: 'pending'
                });
                showPendingScreen('pending');
                // リアルタイムで承認状態を監視
                pendingStatusListenerRef = userRef.child('status');
                pendingStatusListener = pendingStatusListenerRef.on('value', (snap) => {
                    const newStatus = snap.val();
                    if (newStatus === 'approved') {
                        userRef.child('status').off('value');
                        pendingStatusListener = null;
                        pendingStatusListenerRef = null;
                        location.reload();
                    } else if (newStatus === 'rejected') {
                        showPendingScreen('rejected');
                    }
                });
                return;
            }

            const userData = snapshot.val();
            const status = userData.status || 'approved'; // 既存ユーザーはapproved扱い

            if (status === 'approved') {
                // 承認済み → アプリ表示
                hideAllScreens();
                document.getElementById('appContainer').classList.remove('hidden');
                document.getElementById('logoutBtnContainer').style.display = 'flex';

                // 本人情報を保持（自分のシフトカード・申請者の自動選択に使う）
                currentUserData = {
                    uid: user.uid,
                    displayName: userData.displayName || user.displayName || '',
                    staffId: userData.staffId || user.email.split('@')[0],
                    employeeName: userData.employeeName || null
                };

                // recordLastLogin がフラグを立てる前に「本当のログインか（リロードではないか）」を控えておく
                const isFreshLogin = isFreshLoginSession();

                // 最終ログインを記録し、前回ログインをヘッダーに表示
                recordLastLogin(userRef, userData);

                // 管理者暗証番号は承認済みユーザーだけが読めるのでここで取得
                loadAdminPin();

                // ログイン後にデータリスナーを再セットアップして描画
                if (dataListenersAttached) {
                    // 既存リスナーを解除してから再設定
                    detachDataListeners();
                }
                loadData();
                loadOrderFeedback();
                render();
                fetchWeatherData();

                // 販売記録アルバムを見られる人かどうかを確認し、該当者にだけ欄を出す
                initSalesPhotoAccess();
                applyLaborCostAccess();
                applyReservationAccess();

                // 本当のログイン時だけ、未読のお知らせをポップアップ表示（リロードでは出さない）
                if (isFreshLogin) showLoginAnnouncements(user.uid, userData);
                // 予約情報は対象の3名にだけ、ログインのたびに出す（お知らせの手前に重ねて開く）
                if (isFreshLogin) showLoginReservationInfo();

                // 無操作・離席の自動ログアウト監視を開始
                startAutoLogoutWatch();

                // アプリ閲覧をログイン名で記録（認証確定前に記録すると「未ログイン」になるためここで行う）
                const loginStaffId = userData.staffId || user.email.split('@')[0];
                trackUsage('app_view', userData.displayName || loginStaffId);

                if (typeof initApp === 'function') {
                    initApp();
                }

                // 特定の従業員番号は自動で管理者モードで開始（PIN入力不要）
                if ((AUTO_ADMIN_STAFF_IDS.includes(loginStaffId) || LABOR_COST_STAFF_IDS.includes(loginStaffId)) && typeof switchToAdmin === 'function') {
                    switchToAdmin();
                }

                // プッシュ通知許可済みならFCMトークンを再取得（ローテーション追従）
                if (typeof refreshFcmTokenIfGranted === 'function') {
                    refreshFcmTokenIfGranted();
                }
            } else if (status === 'pending') {
                // 承認待ち → 待機画面
                showPendingScreen('pending');
                // リアルタイムで承認状態を監視
                pendingStatusListenerRef = userRef.child('status');
                pendingStatusListener = pendingStatusListenerRef.on('value', (snap) => {
                    const newStatus = snap.val();
                    if (newStatus === 'approved') {
                        userRef.child('status').off('value');
                        pendingStatusListener = null;
                        pendingStatusListenerRef = null;
                        location.reload();
                    } else if (newStatus === 'rejected') {
                        showPendingScreen('rejected');
                    }
                });
            } else if (status === 'rejected') {
                // 却下 → 却下画面
                showPendingScreen('rejected');
            }
        });

    } else {
        // 未ログイン
        currentUser = null;
        currentUserData = null;
        stopAutoLogoutWatch();
        clearLastActive();
        console.log('未ログイン');

        // ログアウト後の後始末: 管理者モード・データ購読・メモリ上のデータを残さない
        if (typeof state !== 'undefined') {
            if (state.isAdmin && typeof switchToStaff === 'function') switchToStaff();
            if (typeof dataRefKeys !== 'undefined') dataRefKeys.forEach(key => { state[key] = []; });
        }
        if (dataListenersAttached && typeof detachDataListeners === 'function') detachDataListeners();
        if (typeof resetSalesPhotos === 'function') resetSalesPhotos();
        if (typeof resetLaborCost === 'function') resetLaborCost();
        if (typeof resetReservations === 'function') resetReservations();

        clearLoginRecorded();

        hideAllScreens();
        document.getElementById('authContainer').classList.add('show');

        // 自動ログアウトで戻ってきた場合は理由を表示
        const logoutReason = consumeLogoutReason();
        showAuthInfo(LOGOUT_REASON_MESSAGES[logoutReason] || '');

        // ブラウザ自動入力対策：ログイン画面を出すたびにパスワード欄をクリア
        const loginPwEl = document.getElementById('loginPassword');
        const registerPwEl = document.getElementById('registerPassword');
        if (loginPwEl) loginPwEl.value = '';
        if (registerPwEl) registerPwEl.value = '';
        resetPasswordVisibility();

        // この端末に記憶した従業員番号を自動入力
        applyRememberedStaffId();
    }
});

// ==========================================
// 自動ログアウト（最終操作時刻ベース・sessionStorage に永続化）
// ==========================================
// 最終操作時刻を sessionStorage に持つことで、リロード・PWA再起動・タブ復元でも
// 経過時間を検査できる。画面を開いたまま放置した場合も60秒ごとの監視で検出する。
const AUTO_LOGOUT_MS = 30 * 60 * 1000; // 30分以上操作が無ければログアウト
const LAST_ACTIVE_KEY = 'shiftApp.lastActiveAt';
const ACTIVITY_THROTTLE_MS = 1000; // 操作イベントの書き込み間引き
let autoLogoutIntervalId = null;
let lastActivityWrite = 0;

function readLastActive() {
    try {
        const v = parseInt(sessionStorage.getItem(LAST_ACTIVE_KEY), 10);
        return Number.isFinite(v) ? v : null;
    } catch (e) {
        return null;
    }
}

function touchActivity(force) {
    const now = Date.now();
    if (!force && now - lastActivityWrite < ACTIVITY_THROTTLE_MS) return;
    lastActivityWrite = now;
    try { sessionStorage.setItem(LAST_ACTIVE_KEY, String(now)); } catch (e) { /* プライベートモード等 */ }
}

function clearLastActive() {
    lastActivityWrite = 0;
    try { sessionStorage.removeItem(LAST_ACTIVE_KEY); } catch (e) { /* noop */ }
}

// 記録が無い（新規ログイン直後など）場合は期限切れ扱いにしない
function isSessionExpired() {
    const last = readLastActive();
    return last !== null && Date.now() - last >= AUTO_LOGOUT_MS;
}

function checkAutoLogout(reason) {
    if (!currentUser) return false;
    if (isSessionExpired()) {
        console.log('自動ログアウト（' + reason + '）');
        setLogoutReason('idle');
        auth.signOut();
        return true;
    }
    return false;
}

function startAutoLogoutWatch() {
    stopAutoLogoutWatch();
    touchActivity(true);
    autoLogoutIntervalId = setInterval(() => checkAutoLogout('無操作タイマー'), 60 * 1000);
}

function stopAutoLogoutWatch() {
    if (autoLogoutIntervalId) {
        clearInterval(autoLogoutIntervalId);
        autoLogoutIntervalId = null;
    }
}

function handleVisibilityChange() {
    if (!currentUser) return;
    if (document.visibilityState === 'visible') {
        // 復帰時は実時刻で経過チェック（モバイルでタイマーが停止していてもOK）
        checkAutoLogout('復帰時に経過時間オーバー');
    }
}

document.addEventListener('visibilitychange', handleVisibilityChange);

// ユーザー操作を最終操作時刻として記録
['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach(ev => {
    document.addEventListener(ev, () => { if (currentUser) touchActivity(false); }, { passive: true });
});

// エラーメッセージを表示
function showAuthError(message) {
    const errorEl = document.getElementById('authError');
    errorEl.textContent = message;
    errorEl.classList.add('show');
    setTimeout(() => {
        errorEl.classList.remove('show');
    }, 5000);
}

// ログイン/登録モードの切り替え
let isLoginMode = true;

document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('registerForm');
    const toggleAuthMode = document.getElementById('toggleAuthMode');
    const toggleText = document.getElementById('toggleText');
    const authSubtitle = document.getElementById('authSubtitle');
    const logoutBtn = document.getElementById('logoutBtn');

    // テーマ切替ボタン（ログイン画面・アプリ本体）
    applyTheme(getTheme(), false);
    document.querySelectorAll('.theme-toggle').forEach(btn => btn.addEventListener('click', toggleTheme));

    // パスワードの表示/非表示切替
    document.querySelectorAll('.pw-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = document.getElementById(btn.dataset.target);
            if (!input) return;
            const show = input.type === 'password';
            input.type = show ? 'text' : 'password';
            btn.textContent = show ? '🙈' : '👁';
            btn.setAttribute('aria-label', show ? 'パスワードを隠す' : 'パスワードを表示');
            btn.setAttribute('aria-pressed', show ? 'true' : 'false');
            input.focus();
        });
    });

    // 記憶した従業員番号の自動入力と「番号を消す」リンク
    applyRememberedStaffId();
    const forgetLink = document.getElementById('forgetStaffId');
    if (forgetLink) {
        forgetLink.addEventListener('click', () => {
            clearLastStaffId();
            const idInput = document.getElementById('loginStaffId');
            if (idInput) { idInput.value = ''; idInput.focus(); }
            applyRememberedStaffId();
        });
    }
    // 番号が入っている端末ではパスワード欄から始める（タッチ端末はキーボードが勝手に開くので除く）
    if (readLastStaffId() && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
        const pwInput = document.getElementById('loginPassword');
        if (pwInput) pwInput.focus();
    }

    // 従業員番号の入力制限（3桁の数字のみ）
    const staffIdInputs = document.querySelectorAll('.staff-id-input');
    staffIdInputs.forEach(input => {
        input.addEventListener('input', (e) => {
            // 数字のみ許可
            e.target.value = e.target.value.replace(/[^0-9]/g, '');
            // 3桁まで
            if (e.target.value.length > 3) {
                e.target.value = e.target.value.slice(0, 3);
            }
        });
    });
    
    // パスワードの入力制限（4桁の数字のみ）
    const passwordInputs = document.querySelectorAll('.password-input');
    passwordInputs.forEach(input => {
        input.addEventListener('input', (e) => {
            // 数字のみ許可
            e.target.value = e.target.value.replace(/[^0-9]/g, '');
            // 4桁まで
            if (e.target.value.length > 4) {
                e.target.value = e.target.value.slice(0, 4);
            }
        });
    });
    
    // ログイン/登録の切り替え
    toggleAuthMode.addEventListener('click', () => {
        isLoginMode = !isLoginMode;
        
        if (isLoginMode) {
            loginForm.style.display = 'flex';
            registerForm.style.display = 'none';
            authSubtitle.textContent = 'ログインしてください';
            toggleText.textContent = 'まだ登録していない方は';
            toggleAuthMode.textContent = '新規登録';
        } else {
            loginForm.style.display = 'none';
            registerForm.style.display = 'flex';
            authSubtitle.textContent = '新規アカウント作成';
            toggleText.textContent = 'すでに登録済みの方は';
            toggleAuthMode.textContent = 'ログイン';
        }
        
        // エラー・情報メッセージをクリア
        document.getElementById('authError').classList.remove('show');
        showAuthInfo('');
    });
    
    // ログイン処理
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const staffId = document.getElementById('loginStaffId').value.trim();
        const password = document.getElementById('loginPassword').value.trim();
        const submitBtn = loginForm.querySelector('button[type="submit"]');
        
        // 入力チェック
        if (staffId.length !== 3) {
            showAuthError('従業員番号は3桁で入力してください');
            return;
        }
        if (password.length !== 4) {
            showAuthError('パスワードは4桁で入力してください');
            return;
        }
        
        try {
            submitBtn.disabled = true;
            submitBtn.textContent = 'ログイン中...';
            
            const email = staffIdToEmail(staffId);
            const fullPassword = convertPassword(password);
            
            await auth.signInWithEmailAndPassword(email, fullPassword);
            // ログイン成功（onAuthStateChangedで処理される）。番号だけこの端末に記憶する
            saveLastStaffId(staffId);
            showAuthInfo('');
            
        } catch (error) {
            console.error('ログインエラー:', error);
            let errorMessage = 'ログインに失敗しました';
            
            switch (error.code) {
                case 'auth/user-not-found':
                    errorMessage = '従業員番号またはパスワードが間違っています';
                    break;
                case 'auth/wrong-password':
                    errorMessage = '従業員番号またはパスワードが間違っています';
                    break;
                case 'auth/invalid-credential':
                    errorMessage = '従業員番号またはパスワードが間違っています';
                    break;
                case 'auth/network-request-failed':
                    errorMessage = 'ネットワークエラーが発生しました';
                    break;
                case 'auth/too-many-requests':
                    errorMessage = 'ログイン試行回数が多すぎます。しばらく待ってから再度お試しください';
                    break;
            }
            
            showAuthError(errorMessage);
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'ログイン';
        }
    });
    
    // 新規登録処理
    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const name = document.getElementById('registerName').value.trim();
        const staffId = document.getElementById('registerStaffId').value.trim();
        const password = document.getElementById('registerPassword').value.trim();
        const submitBtn = registerForm.querySelector('button[type="submit"]');
        
        // 入力チェック
        if (!name) {
            showAuthError('名前を入力してください');
            return;
        }
        if (staffId.length !== 3) {
            showAuthError('従業員番号は3桁で入力してください');
            return;
        }
        if (password.length !== 4) {
            showAuthError('パスワードは4桁で入力してください');
            return;
        }
        
        try {
            submitBtn.disabled = true;
            submitBtn.textContent = '登録中...';
            
            const email = staffIdToEmail(staffId);
            const fullPassword = convertPassword(password);
            
            const userCredential = await auth.createUserWithEmailAndPassword(email, fullPassword);
            
            // 表示名を設定
            await userCredential.user.updateProfile({
                displayName: name
            });
            
            // データベースにユーザー情報を保存（承認待ち状態で登録）
            await database.ref('users/' + userCredential.user.uid).set({
                staffId: staffId,
                displayName: name,
                createdAt: new Date().toISOString(),
                status: 'pending'
            });
            
            // 登録成功（onAuthStateChangedで処理される）
            
        } catch (error) {
            console.error('登録エラー:', error);
            let errorMessage = 'アカウント登録に失敗しました';
            
            switch (error.code) {
                case 'auth/email-already-in-use':
                    errorMessage = 'この従業員番号は既に使用されています';
                    break;
                case 'auth/operation-not-allowed':
                    errorMessage = 'メール/パスワード認証が有効になっていません';
                    break;
                case 'auth/network-request-failed':
                    errorMessage = 'ネットワークエラーが発生しました';
                    break;
            }
            
            showAuthError(errorMessage);
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = '新規登録';
        }
    });
    
    // ログアウト処理
    logoutBtn.addEventListener('click', async () => {
        if (confirm('ログアウトしますか？')) {
            try {
                await auth.signOut();
                // ログアウト成功（onAuthStateChangedで処理される）
            } catch (error) {
                console.error('ログアウトエラー:', error);
                alert('ログアウトに失敗しました');
            }
        }
    });
});

// 既存のコードとの統合用：initApp関数を作成（必要に応じて既存の初期化コードを移動）
// function initApp() {
//     // 既存の初期化処理をここに移動
// }



// 設定
let CONFIG = { ADMIN_PIN: '1234' };

// Firebaseから暗証番号を読み込み（settings は認証・承認済みでないと読めないため、ログイン確定後に呼ぶ）
function loadAdminPin() {
    database.ref('settings/adminPin').once('value', snap => {
        if (snap.val()) CONFIG.ADMIN_PIN = snap.val();
    }, err => console.warn('暗証番号の読み込みに失敗:', err && err.message));
}

// 状態管理
const state = {
    currentWeekStart: getWeekStart(new Date()),
    shifts: [],
    fixedShifts: [],
    shiftOverrides: [], // 固定シフトの単日上書き
    changeRequests: [],
    leaveRequests: [],
    holidayRequests: [],
    employees: [],
    messages: [],
    swapRequests: [],
    dailyEvents: [],
    nonDailyAdvice: [], // 非デイリー発注アドバイス
    trendReports: [], // コンビニ3社 新商品ヒット予測レポート
    newProductReports: [], // 週次インテリジェンス（マクロ環境）
    productResearchReports: [], // 新規商品調査レポート
    productResearchFilter: 'all', // 新規商品調査レポートのカテゴリフィルター
    weatherData: {}, // 日付別の天気データ
    selectedColor: '#6366f1',
    isAdmin: false,
    activeAdminTab: 'shiftChanges',
    editingShiftId: null,
    isConnected: false,
    zoomLevel: 100,
    currentPopoverShift: null,
    eventTypeFilter: 'all', // 店舗スケジュールのタイプフィルター
    nonDailyFilter: 'all', // 非デイリーアドバイスのカテゴリフィルター
    dailyChecklist: {}, // カテゴリ別日次チェックリスト
    categoryMemos: [], // カテゴリ別メモ
    selectedAdvisorCategory: null, // 選択中のアドバイザーカテゴリ
    productCategories: [], // 商品分類データ（PMA/情報分類/小分類）
    selectedPmaId: null, // 選択中のPMA ID
    usageStats: [], // 利用統計データ
    specialEvents: [], // 臨時シフト用イベント日
    announcements: [] // ログイン時お知らせ（管理者投稿）
};

// 利用統計の機能カテゴリ定義
const USAGE_FEATURES = {
    // アプリ閲覧
    'app_view': { name: 'アプリ閲覧', category: 'アクセス', icon: '👁️' },
    // シフト関連
    'view_shift': { name: 'シフト表閲覧', category: 'シフト管理', icon: '📅' },
    'add_shift': { name: 'シフト追加', category: 'シフト管理', icon: '➕' },
    'edit_shift': { name: 'シフト編集', category: 'シフト管理', icon: '✏️' },
    'delete_shift': { name: 'シフト削除', category: 'シフト管理', icon: '🗑️' },
    'request_change': { name: 'シフト変更申請', category: 'シフト管理', icon: '🔄' },
    'request_swap': { name: 'シフト交代依頼', category: 'シフト管理', icon: '🤝' },
    'request_leave': { name: '有給申請', category: 'シフト管理', icon: '🏖️' },
    'request_holiday': { name: '休日申請', category: 'シフト管理', icon: '🏠' },
    'create_halfday': { name: '半休作成', category: 'シフト管理', icon: '🌅' },
    'add_special_event': { name: '臨時シフトイベント追加', category: 'シフト管理', icon: '⚡' },
    // 発注・スケジュール管理
    'view_order_advice': { name: '発注アドバイス閲覧', category: '発注・スケジュール管理', icon: '📦' },
    'submit_order_feedback': { name: '発注フィードバック送信', category: '発注・スケジュール管理', icon: '📝' },
    'view_daily_checklist': { name: '日次チェックリスト確認', category: '発注・スケジュール管理', icon: '✅' },
    'update_daily_checklist': { name: '日次チェックリスト更新', category: '発注・スケジュール管理', icon: '☑️' },
    // 非デイリー発注参考情報
    'view_non_daily': { name: '非デイリー参考情報閲覧', category: '非デイリー発注参考情報', icon: '📈' },
    'add_non_daily': { name: '非デイリー参考情報追加', category: '非デイリー発注参考情報', icon: '➕' },
    'edit_non_daily': { name: '非デイリー参考情報編集', category: '非デイリー発注参考情報', icon: '✏️' },
    'delete_non_daily': { name: '非デイリー参考情報削除', category: '非デイリー発注参考情報', icon: '🗑️' },
    // 店舗スケジュール
    'view_daily_events': { name: '店舗スケジュール閲覧', category: '店舗スケジュール', icon: '📅' },
    'add_daily_event': { name: '店舗スケジュール追加', category: '店舗スケジュール', icon: '➕' },
    'edit_daily_event': { name: '店舗スケジュール編集', category: '店舗スケジュール', icon: '✏️' },
    'delete_daily_event': { name: '店舗スケジュール削除', category: '店舗スケジュール', icon: '🗑️' },
    // レポート
    'view_trend_report': { name: 'トレンドレポート閲覧', category: 'レポート', icon: '📊' },
    'add_trend_report': { name: 'トレンドレポート追加', category: 'レポート', icon: '➕' },
    'edit_trend_report': { name: 'トレンドレポート編集', category: 'レポート', icon: '✏️' },
    'delete_trend_report': { name: 'トレンドレポート削除', category: 'レポート', icon: '🗑️' },
    'view_new_product': { name: '週次インテリジェンス（マクロ環境）閲覧', category: 'レポート', icon: '🆕' },
    'add_new_product': { name: '週次インテリジェンス（マクロ環境）追加', category: 'レポート', icon: '➕' },
    'edit_new_product': { name: '週次インテリジェンス（マクロ環境）編集', category: 'レポート', icon: '✏️' },
    'delete_new_product': { name: '週次インテリジェンス（マクロ環境）削除', category: 'レポート', icon: '🗑️' },
    // 販売記録アルバム
    'view_sales_photo': { name: '販売記録アルバム閲覧', category: '販売記録', icon: '📸' },
    'add_sales_photo': { name: '販売記録の写真追加', category: '販売記録', icon: '➕' },
    'edit_sales_photo': { name: '販売記録の編集', category: '販売記録', icon: '✏️' },
    'delete_sales_photo': { name: '販売記録の削除', category: '販売記録', icon: '🗑️' },
    // メッセージ
    'view_messages': { name: 'メッセージ確認', category: 'コミュニケーション', icon: '📩' },
    'send_broadcast': { name: '全員へ通知送信', category: 'コミュニケーション', icon: '📢' },
    'post_announcement': { name: 'ログイン時お知らせ投稿', category: 'コミュニケーション', icon: '📣' },
    // 管理者機能
    'admin_approve': { name: '申請承認', category: '管理者', icon: '✅' },
    'admin_reject': { name: '申請却下', category: '管理者', icon: '❌' },
    'admin_cancel_leave': { name: '有給承認取り消し', category: '管理者', icon: '↩️' },
    'manage_employees': { name: '従業員管理', category: '管理者', icon: '👥' },
    'view_feedback_stats': { name: 'フィードバック集計閲覧', category: '管理者', icon: '📊' },
    'manage_product_categories': { name: '商品分類管理', category: '管理者', icon: '📂' },
    // その他
    'export_pdf': { name: 'PDF出力', category: 'その他', icon: '📄' },
    'print_shift': { name: 'シフト表印刷', category: 'その他', icon: '🖨️' }
};

// Obsidian Calloutの種類定義
const CALLOUT_TYPES = {
    note:     { icon: '✏️', color: '#448aff' },
    tip:      { icon: '💡', color: '#00bfa5' },
    hint:     { icon: '💡', color: '#00bfa5' },
    important:{ icon: '🔥', color: '#ff5252' },
    warning:  { icon: '⚠️', color: '#ff9100' },
    caution:  { icon: '⚠️', color: '#ff9100' },
    danger:   { icon: '⚡', color: '#ff1744' },
    error:    { icon: '❌', color: '#ff1744' },
    info:     { icon: 'ℹ️', color: '#448aff' },
    success:  { icon: '✅', color: '#00c853' },
    check:    { icon: '✅', color: '#00c853' },
    done:     { icon: '✅', color: '#00c853' },
    question: { icon: '❓', color: '#ffab00' },
    faq:      { icon: '❓', color: '#ffab00' },
    help:     { icon: '❓', color: '#ffab00' },
    quote:    { icon: '💬', color: '#9e9e9e' },
    cite:     { icon: '💬', color: '#9e9e9e' },
    example:  { icon: '📋', color: '#7c4dff' },
    abstract: { icon: '📄', color: '#00b0ff' },
    summary:  { icon: '📄', color: '#00b0ff' },
    tldr:     { icon: '📄', color: '#00b0ff' },
    bug:      { icon: '🐛', color: '#ff1744' },
    todo:     { icon: '☑️', color: '#448aff' },
};

// Obsidian記法の前処理（==ハイライト== と コールアウト）
function preprocessObsidian(text) {
    // ==ハイライト== → <mark>ハイライト</mark>
    text = text.replace(/==(.*?)==/g, '<mark>$1</mark>');

    // Obsidian Callout: > [!type] Title の変換
    text = text.replace(
        /^(>\s*)\[!(\w+)\]([+-]?)[ \t]*(.*)?$/gm,
        (match, prefix, type, foldable, title) => {
            const t = type.toLowerCase();
            const callout = CALLOUT_TYPES[t] || CALLOUT_TYPES.note;
            const displayTitle = title || type.charAt(0).toUpperCase() + type.slice(1);
            return `${prefix}<div class="obsidian-callout callout-${t}" style="--callout-color:${callout.color}"><div class="callout-title"><span class="callout-icon">${callout.icon}</span> ${displayTitle}</div><div class="callout-content">`;
        }
    );

    // コールアウト内の後続行 ("> " で始まる行) を処理し、
    // コールアウトでない行が来たらブロックを閉じる
    const lines = text.split('\n');
    const result = [];
    let inCallout = false;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (line.includes('<div class="obsidian-callout')) {
            if (inCallout) {
                result.push('</div></div>\n');
            }
            inCallout = true;
            // callout開始行から "> " プレフィックスを除去
            result.push(line.replace(/^>\s*/, ''));
        } else if (inCallout && /^>\s?/.test(line)) {
            // コールアウト内の継続行
            result.push(line.replace(/^>\s?/, ''));
        } else {
            if (inCallout) {
                result.push('</div></div>\n');
                inCallout = false;
            }
            result.push(line);
        }
    }

    if (inCallout) {
        result.push('</div></div>\n');
    }

    return result.join('\n');
}

// SVGブロック抽出（marked.jsがSVGを破壊するのを防止）
function extractSvgBlocks(text) {
    const svgBlocks = [];
    const processed = text.replace(/<svg[\s\S]*?<\/svg>/gi, (match) => {
        svgBlocks.push(match);
        return `<div data-svg-placeholder="${svgBlocks.length - 1}"></div>`;
    });
    return { text: processed, svgBlocks };
}

// SVGブロック復元
function restoreSvgBlocks(html, svgBlocks) {
    return html.replace(/<div data-svg-placeholder="(\d+)"><\/div>/g, (match, index) => {
        const idx = parseInt(index);
        if (idx < svgBlocks.length) {
            return `<div class="infographic-svg-container">${svgBlocks[idx]}</div>`;
        }
        return match;
    });
}

// 外部スクリプトを必要になった時に1回だけ読み込む（初期ロードを軽くするため）
const scriptLoadPromises = {};
function loadScriptOnce(src) {
    if (!scriptLoadPromises[src]) {
        scriptLoadPromises[src] = new Promise((resolve, reject) => {
            const el = document.createElement('script');
            el.src = src;
            el.onload = resolve;
            el.onerror = () => {
                delete scriptLoadPromises[src];
                reject(new Error('スクリプトの読み込みに失敗しました: ' + src));
            };
            document.head.appendChild(el);
        });
    }
    return scriptLoadPromises[src];
}

// marked（Markdown変換）はレポート表示時に初めて読み込む
function loadMarked() {
    if (typeof marked !== 'undefined') return Promise.resolve();
    return loadScriptOnce('https://cdn.jsdelivr.net/npm/marked@15.0.12/marked.min.js');
}

// Markdownレンダリングヘルパー関数
function renderMarkdown(text) {
    if (!text) return '';
    if (typeof marked !== 'undefined') {
        const { text: cleanText, svgBlocks } = extractSvgBlocks(text);
        const html = marked.parse(preprocessObsidian(cleanText));
        return svgBlocks.length > 0 ? restoreSvgBlocks(html, svgBlocks) : html;
    }
    return text.replace(/\n/g, '<br>');
}

// Markdownプレビュー切替関数
function toggleMarkdownPreview(formGroup, mode) {
    const textarea = formGroup.querySelector('textarea');
    let preview = formGroup.querySelector('.markdown-preview');
    const tabs = formGroup.querySelector('.preview-tabs');

    if (!preview) {
        preview = document.createElement('div');
        preview.className = 'markdown-preview report-content';
        preview.style.display = 'none';
        textarea.parentNode.insertBefore(preview, textarea.nextSibling);
    }

    tabs.querySelectorAll('.preview-tab').forEach(t => t.classList.remove('active'));

    if (mode === 'preview') {
        textarea.style.display = 'none';
        preview.style.display = 'block';
        preview.innerHTML = renderMarkdown(textarea.value);
        // marked が未読み込みなら読み込み後に描き直す（プレビュー表示のままの場合のみ）
        if (typeof marked === 'undefined') {
            loadMarked().then(() => {
                if (preview.style.display === 'block') preview.innerHTML = renderMarkdown(textarea.value);
            }).catch(err => console.error(err));
        }
        tabs.querySelector('[data-mode="preview"]').classList.add('active');
    } else {
        textarea.style.display = '';
        preview.style.display = 'none';
        tabs.querySelector('[data-mode="edit"]').classList.add('active');
    }
}

// 利用統計を記録する関数
function trackUsage(featureId, targetName = null) {
    const feature = USAGE_FEATURES[featureId];
    if (!feature) return;
    // 認証確定前の記録は「未ログイン」として残り誤解を招くため行わない
    if (!currentUser) return;

    // ログインユーザー情報を自動取得
    const user = currentUser;
    const userEmail = user ? user.email : null;
    const userDisplayName = user ? (user.displayName || userEmail?.split('@')[0] || '不明') : '未ログイン';

    const stat = {
        id: Date.now().toString() + '-' + Math.random().toString(36).substr(2, 9),
        featureId: featureId,
        featureName: feature.name,
        category: feature.category,
        userName: userDisplayName,
        userId: user ? user.uid : null,
        userEmail: userEmail || null,
        targetName: targetName || null,
        timestamp: new Date().toISOString(),
        date: formatDate(new Date())
    };

    // Firebaseに保存
    database.ref('usageStats/' + stat.id).set(stat);
}

// 店舗の位置情報（千葉県千葉市）
const STORE_LOCATION = {
    latitude: 35.6074,
    longitude: 140.1065,
    name: '千葉市'
};

// 接続状態の監視
database.ref('.info/connected').on('value', (snap) => {
    const statusEl = document.getElementById('connectionStatus');
    const textEl = statusEl?.querySelector('.status-text');
    if (snap.val() === true) {
        state.isConnected = true;
        statusEl?.classList.remove('disconnected');
        statusEl?.classList.add('connected');
        if (textEl) textEl.textContent = '接続中';
    } else {
        state.isConnected = false;
        statusEl?.classList.remove('connected');
        statusEl?.classList.add('disconnected');
        if (textEl) textEl.textContent = 'オフライン';
    }
});

// ユーティリティ関数
// 週の開始日を取得（月曜日始まり）
function getWeekStart(date) {
    const d = new Date(date);
    const day = d.getDay();
    // 月曜日を0として計算（日曜日は6になる）
    const diff = day === 0 ? 6 : day - 1;
    d.setDate(d.getDate() - diff);
    return d;
}
// 日付をローカルタイムゾーンでフォーマット（YYYY-MM-DD形式）
function formatDate(date) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
// 夜勤明けの継続バーはシフト起点日（前日）を返す
function resolveShiftOriginDate(s) {
    if (s.isOvernightContinuation) {
        const d = new Date(s.date);
        d.setDate(d.getDate() - 1);
        return formatDate(d);
    }
    return s.date;
}
function formatDateTime(str) {
    const d = new Date(str);
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function getDayName(i) { return ['日', '月', '火', '水', '木', '金', '土'][i]; }
function getMonthDay(date) {
    const d = new Date(date);
    return { month: d.getMonth() + 1, day: d.getDate(), dayOfWeek: d.getDay() };
}
function getDayOfWeek(str) { return new Date(str).getDay(); }

// 時刻をフォーマットするヘルパー関数（15分単位対応）
function formatTime(val) {
    const hours = Math.floor(val);
    const mins = Math.round((val - hours) * 60);
    return `${hours}:${mins.toString().padStart(2, '0')}`;
}

// 日付選択時に曜日を表示
function updateShiftDateDay() {
    const dateInput = document.getElementById('shiftDate');
    const dayDisplay = document.getElementById('shiftDateDay');
    if (dateInput.value) {
        const dow = getDayOfWeek(dateInput.value);
        const dayNames = ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'];
        dayDisplay.textContent = dayNames[dow];
        dayDisplay.style.color = dow === 0 ? '#ef4444' : dow === 6 ? '#3b82f6' : 'inherit';
    } else {
        dayDisplay.textContent = '';
    }
}

// 常時購読するrefキー一覧（シフト表・申請・運用に必要なもの）
const dataRefKeys = ['shifts', 'fixedShifts', 'shiftOverrides', 'changeRequests', 'leaveRequests', 'holidayRequests', 'employees', 'messages', 'swapRequests', 'dailyEvents', 'categoryMemos', 'productCategories', 'specialEvents', 'announcements'];

// レポート系はBase64ファイル等を含み重いため常時購読せず、画面を開いた時に取得する
const onDemandRefKeys = ['nonDailyAdvice', 'trendReports', 'newProductReports', 'productResearchReports'];
const onDemandLoaded = {};

// 再描画予約: 1フレーム内に複数のデータ着信があっても実描画を1回に集約する
const renderQueue = { main: false, adminPanel: false, messageBar: false, advisor: false };
let renderScheduled = false;
function scheduleRender(parts) {
    parts.forEach(p => { renderQueue[p] = true; });
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(() => {
        renderScheduled = false;
        const q = Object.assign({}, renderQueue);
        Object.keys(renderQueue).forEach(k => { renderQueue[k] = false; });
        if (q.main) render();
        else if (q.messageBar) updateMessageBar(); // render() 内でも呼ばれるため main 時は不要
        if (q.advisor) renderOrderAdvisorExtended();
        if (q.adminPanel && state.isAdmin) renderAdminPanel();
    });
}

// Firebase データリスナーを解除
function detachDataListeners() {
    dataRefKeys.forEach(key => {
        database.ref(key).off('value');
    });
    database.ref('dailyChecklist').off('value');
    database.ref('orderFeedback').off('value');
    dataListenersAttached = false;
}

// Firebase からデータを読み込み
function loadData() {
    // 呼び出し経路が複数あるため、二重登録を防いでから張り直す
    if (dataListenersAttached) detachDataListeners();
    dataListenersAttached = true;
    dataRefKeys.forEach(key => {
        database.ref(key).on('value', snap => {
            const data = snap.val();
            if (shiftDraftActive && SHIFT_DRAFT_KEYS.includes(key)) {
                // 下書き表示中は、本番の最新を画面には出さず控えておく（反映時の突き合わせと差額の計算に使う）
                shiftDraftLive[key] = data ? Object.values(data) : [];
                scheduleRender(['main', 'adminPanel']);
                return;
            }
            state[key] = data ? Object.values(data) : [];
            if (key === 'employees') updateEmployeeSelects();
            // キーに応じて必要な画面だけ再描画を予約する
            if (key === 'messages') {
                scheduleRender(['messageBar', 'adminPanel']);
            } else if (key === 'categoryMemos' || key === 'productCategories') {
                scheduleRender(['advisor', 'adminPanel']);
            } else if (key === 'announcements') {
                scheduleRender(['adminPanel']); // お知らせは管理者一覧だけ描き直す
            } else {
                scheduleRender(['main', 'adminPanel']);
            }
        });
    });
    // dailyChecklistはオブジェクト形式で管理
    database.ref('dailyChecklist').on('value', snap => {
        state.dailyChecklist = snap.val() || {};
    });
}

// レポート系データを必要になった時点で取得する（取得済みなら即解決）
function loadReportDataOnce(keys) {
    const targets = keys.filter(k => !onDemandLoaded[k]);
    // レポート本文は Markdown なので、変換ライブラリもここで一緒に読み込む。
    // 読み込めなくても renderMarkdown が改行だけ変換して表示するため、失敗は握りつぶす
    const markedReady = loadMarked().catch(err => console.error(err));
    return Promise.all([markedReady, ...targets.map(key =>
        database.ref(key).once('value').then(snap => {
            const data = snap.val();
            state[key] = data ? Object.values(data) : [];
            onDemandLoaded[key] = true;
        })
    )]);
}

// 発注・スケジュール情報グループを開いた時にレポート系をまとめて取得・描画する
function refreshReportSections() {
    return loadReportDataOnce(onDemandRefKeys).then(() => {
        renderNonDailyAdvisor();
        renderTrendReports();
        renderNewProductReport();
        renderProductResearch();
    });
}

// 利用統計は統計タブを開いた時に直近分のみ取得する（IDが時系列キーのため limitToLast で新しい順に取れる）
let usageStatsLoaded = false;
function loadUsageStatsOnce() {
    if (usageStatsLoaded) return Promise.resolve();
    return database.ref('usageStats').limitToLast(3000).once('value').then(snap => {
        const data = snap.val();
        state.usageStats = data ? Object.values(data) : [];
        usageStatsLoaded = true;
    });
}

// Firebase にデータを保存
function saveToFirebase(key, data) {
    // オンデマンドキーは取得前に保存するとノード全体を上書きして消すため、ここで防ぐ
    if (onDemandRefKeys.includes(key) && !onDemandLoaded[key]) {
        console.warn(`${key} が未読み込みのため保存を中止しました`);
        alert('データの読み込みが完了していないため保存できませんでした。もう一度お試しください。');
        return;
    }
    // 下書きモード中のシフトの保存は、本番ではなく下書きに書く
    if (shiftDraftActive) {
        const queued = shiftDraftQueueSave(key, data);
        if (queued) return queued;
    }
    const ref = database.ref(key);
    // 権限エラー等で書き込めなかった時は必ず知らせる（成功表示のまま気づけないのを防ぐ）
    return ref.set(data.reduce((acc, item) => { acc[item.id] = item; return acc; }, {})).catch(err => {
        console.error(`${key} の保存に失敗:`, err);
        showToast('保存に失敗しました。通信状態を確認して、もう一度お試しください。', 'error');
    });
}

// トースト通知（操作を止めない完了・エラー表示）。タップで即閉じる
function showToast(message, type = 'success') {
    let container = document.getElementById('toastContainer');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toastContainer';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = 'toast toast-' + type;
    // エラーは読み上げを割り込ませ、完了通知は控えめに伝える
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;
    const close = () => {
        if (!toast.isConnected) return;
        toast.classList.add('toast-out');
        setTimeout(() => toast.remove(), 200);
    };
    toast.addEventListener('click', close);
    container.appendChild(toast);
    // 長い文やエラーは読み切れるよう長めに出す
    const duration = (type === 'error' ? 6000 : 3000) + Math.min(4000, Math.max(0, message.length - 20) * 60);
    setTimeout(close, duration);
}

// 従業員セレクト更新
function updateEmployeeSelects() {
    ['shiftName', 'leaveName', 'holidayName', 'holidaySwapPartner', 'swapTargetEmployee', 'changeApplicant', 'swapApplicant'].forEach(id => {
        const sel = document.getElementById(id);
        if (!sel) return;
        sel.innerHTML = '<option value="">選択してください</option>';
        state.employees.forEach(e => {
            const opt = document.createElement('option');
            opt.value = e.name;
            opt.textContent = e.name;
            sel.appendChild(opt);
        });
    });
}

// 担当者色マップ
function getNameColors() {
    const map = {};
    [...state.shifts, ...state.fixedShifts].forEach(s => { if (!map[s.name]) map[s.name] = s.color; });
    return map;
}

// 時間ヘッダー
function renderTimeHeader() {
    const h = document.getElementById('timeHeader');
    h.innerHTML = '';
    for (let i = 0; i < 24; i++) {
        const c = document.createElement('div');
        c.className = 'time-cell';
        c.textContent = `${i}時`;
        h.appendChild(c);
    }
}

// バー配置の幾何は inline style で書くため JS 側で一元管理する（CSS に同値を書かない）
// barH/pitch の差（6px）がバー同士の隙間。スマホの .shift-bar に min-height を付けると上書きされるので注意
const GANTT_GEO = { barTop: 8, barH: 26, barHTasks: 30, pitch: 32, minH: 80, bottomPad: 8 };

// シフトレベル計算（重なるシフトを縦に並べる）
function calculateShiftLevels(shifts) {
    const levels = {};

    // 各シフトの表示用終了時間を計算（夜勤は開始日は24時まで表示）
    const getDisplayEndHour = (s) => {
        if (s.overnight && !s.isOvernightContinuation) {
            return 24; // 夜勤シフトの開始日は24時（0時）まで
        }
        return s.endHour;
    };

    // 開始時間でソート、同じ場合はIDでソート（安定したソートのため）
    const sorted = [...shifts].sort((a, b) => {
        if (a.startHour !== b.startHour) return a.startHour - b.startHour;
        return String(a.id).localeCompare(String(b.id));
    });

    sorted.forEach(s => {
        let lvl = 0;
        const sStart = s.startHour;
        const sEnd = getDisplayEndHour(s);

        for (const o of sorted) {
            if (o.id === s.id || levels[o.id] === undefined) continue;
            const oStart = o.startHour;
            const oEnd = getDisplayEndHour(o);

            // 時間帯が重なるかチェック（開始=終了の場合も重なりとみなす）
            const overlaps = !(sEnd < oStart || sStart > oEnd);
            if (overlaps && levels[o.id] >= lvl) {
                lvl = levels[o.id] + 1;
            }
        }
        levels[s.id] = lvl;
    });

    return levels;
}

// ガント上のバー類・アイコンのイベントは、バー1本ごとに登録せず ganttBody への委譲1式で処理する
// （再描画のたびに数百個のリスナーを張り直すコストと、モバイルのタップ遅延を避ける）
const ganttTouch = { moved: false, startX: 0, startY: 0, startTime: 0 };

function initGanttDelegation() {
    const body = document.getElementById('ganttBody');
    if (!body || body.dataset.delegated) return;
    body.dataset.delegated = '1';

    body.addEventListener('click', (e) => {
        const eventIcon = e.target.closest('.event-icon');
        if (eventIcon) {
            e.stopPropagation();
            showEventPopover(eventIcon.dataset.date, e);
            return;
        }
        const leaveBar = e.target.closest('.leave-bar');
        if (leaveBar) {
            if (leaveBar._cancelLeave) leaveBar._cancelLeave();
            return;
        }
        const holidayBar = e.target.closest('.holiday-bar');
        if (holidayBar) {
            if (holidayBar._deleteHoliday) holidayBar._deleteHoliday();
            return;
        }
        const dayOffBar = e.target.closest('.day-off-bar');
        if (dayOffBar && dayOffBar._shiftData) {
            if (!state.isAdmin) return;
            e.stopPropagation();
            showShiftPopover(dayOffBar._shiftData, dayOffBar, e);
            return;
        }
        const shiftBar = e.target.closest('.shift-bar');
        if (shiftBar && shiftBar._shiftData) {
            if (!state.isAdmin) return;
            // ポップオーバーは開くだけで何も変更しないため、確認は挟まない
            showShiftPopover(shiftBar._shiftData, e, shiftBar);
        }
    });

    body.addEventListener('touchstart', (e) => {
        ganttTouch.moved = false;
        ganttTouch.startTime = Date.now();
        if (e.touches.length === 1) {
            ganttTouch.startX = e.touches[0].clientX;
            ganttTouch.startY = e.touches[0].clientY;
        }
        // シフトバー上ではピンチズームとの競合を防ぐため伝播を止める（従来挙動を踏襲）
        if (e.target.closest('.shift-bar')) e.stopPropagation();
    }, { passive: true });

    body.addEventListener('touchmove', (e) => {
        if (e.touches.length === 1) {
            const dX = Math.abs(e.touches[0].clientX - ganttTouch.startX);
            const dY = Math.abs(e.touches[0].clientY - ganttTouch.startY);
            if (dX > 10 || dY > 10) ganttTouch.moved = true;
        } else {
            ganttTouch.moved = true;
        }
    }, { passive: true });

    body.addEventListener('touchend', (e) => {
        const eventIcon = e.target.closest('.event-icon');
        if (eventIcon) {
            e.preventDefault();
            e.stopPropagation();
            showEventPopover(eventIcon.dataset.date, e);
            return;
        }
        const leaveBar = e.target.closest('.leave-bar');
        if (leaveBar) {
            if (!ganttTouch.moved && leaveBar._cancelLeave) {
                e.preventDefault();
                e.stopPropagation();
                leaveBar._cancelLeave();
            }
            return;
        }
        const holidayBar = e.target.closest('.holiday-bar');
        if (holidayBar) {
            if (!ganttTouch.moved && holidayBar._deleteHoliday) {
                e.preventDefault();
                e.stopPropagation();
                holidayBar._deleteHoliday();
            }
            return;
        }
        const dayOffBar = e.target.closest('.day-off-bar');
        if (dayOffBar && dayOffBar._shiftData) {
            if (!ganttTouch.moved && state.isAdmin) {
                e.preventDefault();
                e.stopPropagation();
                showShiftPopover(dayOffBar._shiftData, dayOffBar, e);
            }
            return;
        }
        const shiftBar = e.target.closest('.shift-bar');
        if (shiftBar && shiftBar._shiftData) {
            const duration = Date.now() - ganttTouch.startTime;
            if (ganttTouch.moved || duration > 500) return;
            if (!state.isAdmin) return;
            e.preventDefault();
            e.stopPropagation();
            // スクロール中の誤タップは上の moved / duration 判定で除外済み。確認は挟まず直接開く
            showShiftPopover(shiftBar._shiftData, {
                clientX: ganttTouch.startX,
                clientY: ganttTouch.startY,
                target: shiftBar
            }, shiftBar);
        }
    }, { passive: false });
}

// ガントチャート
// 描画・集計1回ぶんの索引を作る。ガントチャートと人件費集計の両方が使う
function buildShiftIndex() {
    // 描画1回ぶんの索引。全期間ぶん溜まったシフトを1日ごとに何度も走査しないよう、先に日付で束ねる
    // （配列内の並びは元の state と同じ順になる）
    const groupByDate = (list) => {
        const map = new Map();
        for (const item of list) {
            const bucket = map.get(item.date);
            if (bucket) bucket.push(item); else map.set(item.date, [item]);
        }
        return map;
    };
    const shiftsByDate = groupByDate(state.shifts);
    const overridesByDate = groupByDate(state.shiftOverrides);
    const shiftsOn = (d) => shiftsByDate.get(d) || [];
    const overridesOn = (d) => overridesByDate.get(d) || [];
    // 休日・有給の判定はどれも承認済みだけを見るので、先に絞っておく
    const approvedLeaves = state.leaveRequests.filter(r => r.status === 'approved');
    const approvedHolidays = state.holidayRequests.filter(r => r.status === 'approved');
    return { shiftsOn, overridesOn, approvedLeaves, approvedHolidays };
}

// 指定日のガントチャートに並ぶ勤務の一覧を返す（通常シフト・固定シフト・単日上書き・交代・
// 承認済みの休日と有給を反映したもの）。画面には触らない。
// 注意: 夜勤の翌日継続分（isOvernightContinuation）と、休日上書き（isDayOff）の要素も含まれる
function collectDayShifts(dateStr, index) {
    const { shiftsOn, overridesOn, approvedLeaves, approvedHolidays } = index;
    const date = spParseDate(dateStr);
    const dayOfWeek = date.getDay();

    // シフト収集
    const dayShifts = shiftsOn(dateStr);
    const prevDate = new Date(date); prevDate.setDate(prevDate.getDate() - 1);
    const prevStr = formatDate(prevDate);
    const overnight = shiftsOn(prevStr).filter(s => s.overnight).map(s => ({
        ...s, id: `on-${s.id}`, date: dateStr, startHour: 0, endHour: s.endHour, isOvernightContinuation: true
    }));

    // 有給による上書きシフトのIDを取得
    const leaveOverrideFixedIds = dayShifts
        .filter(s => s.isLeaveOverride && s.fixedShiftOverride)
        .map(s => s.fixedShiftOverride);

    // この日の単日上書きデータを取得
    const dayOverrides = overridesOn(dateStr);

    // 臨時シフト：イベント日は固定シフトを停止
    const specialEvent = getSpecialEvent(dateStr);
    const isSpecialDay = specialEvent && specialEvent.suppressFixed !== false;
    // 固定シフト（ただし、同じ日・同じ時間帯に通常シフトがある場合は除外、有給上書きも除外）
    const fixed = state.fixedShifts.filter(f => {
        // 曜日チェック
        // イベント日は固定シフトを停止
        if (isSpecialDay) return false;
        if (f.dayOfWeek !== dayOfWeek) return false;
        // 有効期間チェック
        if (f.startDate && dateStr < f.startDate) return false;
        if (f.endDate && dateStr > f.endDate) return false;
        return true;
    }).map(f => {
        // 単日上書きがあるか確認
        const override = dayOverrides.find(o => o.fixedShiftId === f.id);
        if (override) {
            // 「前日から開始」に変更した日は、前日の通常シフトが本体なのでこの日のバーは出さない
            if (isPrevDayMoveActive(override)) return null;
            // 休日上書きの場合は休日バーとして表示
            if (override.isDayOff) {
                return {
                    ...f,
                    id: `fx-${f.id}-${dateStr}`,
                    date: dateStr,
                    isFixed: true,
                    hasOverride: true,
                    isDayOff: true,
                    overrideId: override.id
                };
            }
            // 上書きデータを適用
            return {
                ...f,
                ...override,
                id: `fx-${f.id}-${dateStr}`,
                date: dateStr,
                isFixed: true,
                hasOverride: true,
                overrideId: override.id
            };
        }
        return {
            ...f, id: `fx-${f.id}-${dateStr}`, date: dateStr, isFixed: true
        };
    }).filter(f => {
        if (!f) return false;
        // 有給による上書きがある場合は除外
        if (leaveOverrideFixedIds.includes(f.id.replace(`fx-`, '').replace(`-${dateStr}`, ''))) {
            return false;
        }
        // 元のIDを取得（fx-xxx-dateStr形式から）
        const originalId = f.id.split('-')[1];
        if (leaveOverrideFixedIds.includes(originalId)) {
            return false;
        }
        // 同じ日・同じ固定シフトから交代された通常シフトがあるか確認
        return !dayShifts.some(s =>
            s.swapHistory &&
            s.startHour === f.startHour &&
            s.endHour === f.endHour &&
            s.swapHistory.previousName === f.name
        );
    });

    const prevDow = (dayOfWeek + 6) % 7;
    // 有給による上書きを夜勤継続分にも適用
    const leaveOverrideFixedIdsForOvernight = shiftsOn(prevStr)
        .filter(s => s.isLeaveOverride && s.fixedShiftOverride)
        .map(s => s.fixedShiftOverride);

    // 前日の単日上書きデータを取得
    const prevDayOverrides = overridesOn(prevStr);
            
    const fixedOvernight = state.fixedShifts.filter(f => {
        // 曜日・夜勤チェック
        // 前日がイベント日の場合は固定夜勤継続も停止
        const prevSpecialEvent = getSpecialEvent(prevStr);
        if (prevSpecialEvent && prevSpecialEvent.suppressFixed !== false) return false;
        if (f.dayOfWeek !== prevDow) return false;
        // 有効期間チェック（前日の日付でチェック）
        if (f.startDate && prevStr < f.startDate) return false;
        if (f.endDate && prevStr > f.endDate) return false;
        // 単日上書きを考慮した実効の夜勤フラグで判定
        // （上書きで夜勤化した日は継続を出し、夜勤解除・休日化した日は出さない）
        const override = prevDayOverrides.find(o => o.fixedShiftId === f.id);
        return override ? (!override.isDayOff && !!override.overnight) : !!f.overnight;
    }).map(f => {
        // 単日上書きがあるか確認
        const override = prevDayOverrides.find(o => o.fixedShiftId === f.id);
        // 休日上書きの場合は夜勤継続なし
        if (override && override.isDayOff) return null;
        if (override && override.overnight) {
            return {
                ...f,
                ...override,
                id: `fxo-${f.id}-${dateStr}`,
                date: dateStr,
                startHour: 0,
                endHour: override.endHour,
                isFixed: true,
                isOvernightContinuation: true,
                hasOverride: true,
                overrideId: override.id
            };
        }
        return {
            ...f, id: `fxo-${f.id}-${dateStr}`, date: dateStr, startHour: 0, endHour: f.endHour, isFixed: true, isOvernightContinuation: true
        };
    }).filter(f => {
        if (!f) return false;
        const originalId = f.id.split('-')[1];
        if (leaveOverrideFixedIdsForOvernight.includes(originalId)) return false;
        // 前日に交代済みの通常シフトがある場合は旧担当の継続バーを出さない
        const orig = state.fixedShifts.find(x => x.id === originalId);
        const swappedPrev = orig && shiftsOn(prevStr).some(s =>
            s.swapHistory &&
            s.swapHistory.previousName === orig.name &&
            s.startHour === orig.startHour &&
            s.endHour === orig.endHour
        );
        return !swappedPrev;
    });

    // 通常シフトからhiddenフラグのものを除外
    const visibleDayShifts = dayShifts.filter(s => !s.hidden && !s.isLeaveOverride);
    const visibleOvernight = overnight.filter(s => !s.hidden && !s.isLeaveOverride);

    const all = [...visibleDayShifts, ...visibleOvernight, ...fixed, ...fixedOvernight];

    // 指定日を起点とする承認済みの休日・有給があるか判定
    const isOffOnDate = (name, d) => {
        const covers = (r) => {
            if (r.status !== 'approved') return false;
            if (r.name !== name) return false;
            if (r.halfDayType) return false; // 半休は除外対象外
            if (!(d >= r.startDate && d <= r.endDate)) return false;

            // shiftTimesがある場合は、該当日のデータが存在するかチェック（最優先）
            if (r.shiftTimes && Object.keys(r.shiftTimes).length > 0) {
                return !!r.shiftTimes[d];
            }
            // selectedShiftsがある場合は、該当日のシフトが存在するかチェック
            if (r.selectedShifts && r.selectedShifts.length > 0) {
                return r.selectedShifts.some(s => s.date === d);
            }
            // どちらもない場合は従来の期間ベースの除外
            return true;
        };
        return approvedHolidays.some(covers) || approvedLeaves.some(covers);
    };

    // 全日休み・有給の担当者のシフトを除外したリスト
    // 夜勤の翌日継続バーは前日開始のシフトなので、前日を起点日として判定する
    const filteredAll = all.filter(s => {
        const originDate = s.isOvernightContinuation ? prevStr : dateStr;
        return !isOffOnDate(s.name, originDate);
    });

    return filteredAll;
}

function renderGanttBody(todayStr = formatDate(new Date())) {
    const body = document.getElementById('ganttBody');
    initGanttDelegation();
    body.innerHTML = '';

    const shiftIndex = buildShiftIndex();
    const { approvedLeaves, approvedHolidays } = shiftIndex;
    const laborCache = new Map(); // 人件費の期間計算を、この描画のあいだ使い回す
    const laborLiveCache = { index: null, days: new Map() }; // 下書き表示中の、本番の人件費
    renderShiftDraftBar();

    for (let i = 0; i < 7; i++) {
        const date = new Date(state.currentWeekStart);
        date.setDate(date.getDate() + i);
        const dateStr = formatDate(date);
        const { day, dayOfWeek } = getMonthDay(date);

        const row = document.createElement('div');
        row.className = 'gantt-row';
        row.dataset.date = dateStr; // 自分のシフトカードからの移動先検索に使う

        // 祝日判定を先に行う
        const holidayName = getJapaneseHoliday(date);

        let dayClass = 'date-day';
        if (dayOfWeek === 0 || holidayName) dayClass += ' sunday'; // 祝日も赤色に
        else if (dayOfWeek === 6) dayClass += ' saturday';

        // 行全体（タイムライン含む）の色分け用クラス
        const isToday = dateStr === todayStr;
        if (dayOfWeek === 6) row.classList.add('is-saturday');
        if (dayOfWeek === 0 || holidayName) row.classList.add('is-sunday');
        if (isToday) row.classList.add('is-today');

        const label = document.createElement('div');
        label.className = 'gantt-date-label';
        if (holidayName) label.classList.add('is-holiday');

        // 基本の日付表示
        let labelHTML = `<span class="date-number${holidayName ? ' holiday' : ''}">${day}</span><span class="${dayClass}">${getDayName(dayOfWeek)}</span>`;
        if (isToday) labelHTML += '<span class="today-badge">今日</span>';

        // 天気予報を追加
        const weather = state.weatherData[dateStr];
        if (weather) {
            const weatherInfo = getWeatherInfo(weather.weatherCode);

            // 昨年比較用の差分計算
            let lastYearHtml = '';
            if (weather.lastYearTempMax !== null && weather.lastYearTempMin !== null) {
                const diffMax = weather.tempMax - weather.lastYearTempMax;
                const diffSign = diffMax >= 0 ? '+' : '';
                const diffClass = diffMax >= 0 ? 'temp-diff-plus' : 'temp-diff-minus';
                lastYearHtml = `<div class="weather-last-year"><span class="ly-label" data-short="昨">昨年</span> <span class="temp-max">${weather.lastYearTempMax}°</span>/<span class="temp-min">${weather.lastYearTempMin}°</span> <span class="${diffClass}">${diffSign}${diffMax}°</span></div>`;
            }

            labelHTML += `<div class="weather-info" title="${weatherInfo.desc}">
                <span class="weather-icon">${weatherInfo.icon}</span>
                <span class="weather-temp"><span class="temp-max">${weather.tempMax}°</span>/<span class="temp-min">${weather.tempMin}°</span></span>
            </div>${lastYearHtml}`;
        }

        // 祝日表示を追加（holidayNameは上で既に取得済み）
        if (holidayName) {
            labelHTML += `<div class="holiday-mark" title="${holidayName}">🎌 ${holidayName}</div>`;
        }

        // 給料日・年金支給日マークを追加
        const payDayInfo = getPayDayInfo(date);
        if (payDayInfo.length > 0) {
            labelHTML += `<div class="payday-marks">${payDayInfo.map(p => 
                `<span class="payday-mark ${p.type}" title="${p.label}">${p.icon} ${p.shortLabel}</span>`
            ).join('')}</div>`;
        }

        // 人件費・売上比・廃棄（店長と担当者が管理者モードの時だけ）
        const laborDay = laborGanttDay(dateStr, shiftIndex, laborCache);
        if (laborDay) {
            // 1行 = 見出し語 + 数値。欄が狭い時は数値が次の行に折り返す
            const line = (cap, value, cls = '') => `<span class="labor-line"><span class="labor-cap">${cap}</span><span class="labor-val ${cls}">${value}</span></span>`;
            labelHTML += `<div class="labor-day-mark" title="人件費（概算）と、売上に対する割合">`
                + line('人件費', laborYen(laborDay.cost))
                + line('売上比', laborDay.sales ? laborRatioText(laborDay.cost, laborDay.sales) : '未入力', laborDay.sales ? 'is-ratio' : 'is-empty');
            // 下書き表示中は、本番との差額も出す
            const liveCost = shiftDraftLiveCost(dateStr, laborLiveCache);
            if (liveCost !== null && Math.round(liveCost) !== Math.round(laborDay.cost)) {
                const diff = laborDay.cost - liveCost;
                labelHTML += line('差額', `${diff < 0 ? '▼' : '▲'}${laborYen(Math.abs(diff))}`, `shift-draft-diff ${diff < 0 ? 'down' : 'up'}`);
            }
            labelHTML += '</div>';
            // 廃棄金額: その日・その月（1日〜月末）の合計・入力した日の平均
            labelHTML += `<div class="labor-day-mark labor-day-waste" title="廃棄金額（税抜）。月計と平均は1日〜月末、平均は入力した日で割った額">`
                + line('廃棄', laborDay.waste ? laborYen(laborDay.waste) : '未入力', laborDay.waste ? 'is-waste' : 'is-empty')
                + (laborDay.wasteMonth.count
                    ? line('月計', laborYen(laborDay.wasteMonth.total)) + line('平均', laborYen(laborDay.wasteMonth.avg))
                    : '')
                + '</div>';
        }

        // 臨時シフト（特別イベント日）表示
        const specialEventForDay = getSpecialEvent(dateStr);
        if (specialEventForDay) {
            labelHTML += `<div class="special-event-mark" title="${specialEventForDay.eventName || 'イベント'}">⚡ ${specialEventForDay.eventName || '臨時シフト'}</div>`;
            label.classList.add('is-special-event');
        }

        // この日のイベントを取得（期間内にある日付を含むイベント）
        const dayEvents = state.dailyEvents.filter(e => {
            const startDate = e.startDate || e.date; // 後方互換性
            const endDate = e.endDate || e.date;
            return dateStr >= startDate && dateStr <= endDate;
        });
        if (dayEvents.length > 0) {
            const eventIcons = getEventTypeIcons();
            let iconsHTML = '<div class="event-icons">';
            dayEvents.forEach(e => {
                const icon = eventIcons[e.type] || eventIcons.other;
                iconsHTML += `<span class="event-icon ${e.type}" data-date="${dateStr}" title="${e.title}">${icon}</span>`;
            });
            iconsHTML += '</div>';
            labelHTML += iconsHTML;
        }

        label.innerHTML = labelHTML;
        // イベントアイコンのクリック/タップは ganttBody への委譲で処理（data-date を参照）

        row.appendChild(label);

        const timeline = document.createElement('div');
        timeline.className = 'gantt-timeline';
        for (let h = 0; h < 24; h++) {
            const cell = document.createElement('div');
            cell.className = 'hour-cell';
            timeline.appendChild(cell);
        }

        // 現在時刻の縦線（今日の行のみ）。位置は毎分 updateNowLine() が style.left だけ更新する
        if (isToday) {
            const nowLine = document.createElement('div');
            nowLine.className = 'now-line';
            nowLine.id = 'ganttNowLine';
            nowLine.dataset.date = todayStr;
            nowLine.style.left = nowLeftPercent();
            timeline.appendChild(nowLine);
        }

        // シフト収集（合成の中身は collectDayShifts に集約）
        const filteredAll = collectDayShifts(dateStr, shiftIndex);

        const levels = calculateShiftLevels(filteredAll);
        const maxLvl = Math.max(0, ...Object.values(levels));
        const { pitch } = GANTT_GEO;
        // 有給・休日バーは最後のシフト段の直下から並べる（以前は baseH=80 分の空白が空いていた）
        const extraTop = GANTT_GEO.barTop + (maxLvl + 1) * pitch;

        filteredAll.forEach(s => timeline.appendChild(createShiftBar(s, levels[s.id])));

        // 有給
        // 複数シフト選択式の申請は startDate〜endDate が「選択した日の最小〜最大」なので、
        // 期間だけで判定すると離れた日を選んだときに間の日にもバーが出てしまう。
        // 休日申請（下記）と同じく、shiftTimes / selectedShifts に該当日があるかで判定する。
        const leaves = approvedLeaves.filter(l => {
            if (l.status !== 'approved') return false;
            if (!(dateStr >= l.startDate && dateStr <= l.endDate)) return false;

            // shiftTimesがある場合は、該当日のデータが存在するかチェック（最優先）
            if (l.shiftTimes && Object.keys(l.shiftTimes).length > 0) {
                return !!l.shiftTimes[dateStr];
            }
            // selectedShiftsがある場合は、該当日のシフトが存在するかチェック
            if (l.selectedShifts && l.selectedShifts.length > 0) {
                return l.selectedShifts.some(s => s.date === dateStr);
            }
            // どちらもない旧データは従来の期間ベースの表示
            return true;
        });
        let barCount = leaves.length;
        leaves.forEach((l, idx) => {
            const bar = document.createElement('div');
            bar.className = 'leave-bar';
            bar.style.top = `${extraTop + idx * pitch}px`;
            bar.style.height = `${pitch - 6}px`;
            
            // シフト時間情報がある場合は、その時間に合わせて表示
            let timeText = '';
            if (l.shiftTimes && l.shiftTimes[dateStr]) {
                const shiftTime = l.shiftTimes[dateStr];
                let start = shiftTime.startHour;
                let end = shiftTime.endHour;
                const overnight = shiftTime.overnight;
                
                // 夜勤の場合は24時まで表示（翌日分は翌日に表示）
                if (overnight) end = 24;
                
                const leftPercent = (start / 24) * 100;
                const widthPercent = ((end - start) / 24) * 100;
                bar.style.left = `${leftPercent}%`;
                bar.style.width = `${widthPercent}%`;
                
                if (overnight) {
                    timeText = ` ${formatTime(start)}-翌${formatTime(shiftTime.endHour)}`;
                } else {
                    timeText = ` ${formatTime(start)}-${formatTime(end)}`;
                }
            }
            // シフト時間情報がない場合は全幅で表示（従来の動作）
            
            bar.textContent = `🏖️ ${l.name} 有給${timeText}`;
            bar.dataset.leaveId = l.id;

            // 管理者のみクリック/タップで取り消し可能
            if (state.isAdmin) {
                bar.style.cursor = 'pointer';
                bar.title = 'クリックで有給を取り消し';
                // クリック/タップは ganttBody への委譲で処理
                bar._cancelLeave = () => {
                    if (confirm(`${l.name}さんの有給（${formatLeaveDates(l)}）を取り消しますか？\n\n※承認時に削除/上書きされたシフトを元に戻します。`)) {
                        cancelLeaveRequest(l.id);
                    }
                };
            }

            timeline.appendChild(bar);
        });

        // 夜勤の有給の翌日分を表示
        const overnightLeaves = approvedLeaves.filter(l => {
            if (l.status !== 'approved' || !l.shiftTimes) return false;
            // 前日の日付を取得
            const prevDate = new Date(dateStr);
            prevDate.setDate(prevDate.getDate() - 1);
            const prevDateStr = formatDate(prevDate);
            // 前日のシフトが夜勤で、前日が有給期間内かチェック
            return l.shiftTimes[prevDateStr] && 
                   l.shiftTimes[prevDateStr].overnight &&
                   prevDateStr >= l.startDate && 
                   prevDateStr <= l.endDate;
        });
        
        overnightLeaves.forEach((l, idx) => {
            const prevDate = new Date(dateStr);
            prevDate.setDate(prevDate.getDate() - 1);
            const prevDateStr = formatDate(prevDate);
            const shiftTime = l.shiftTimes[prevDateStr];
            
            const bar = document.createElement('div');
            bar.className = 'leave-bar overnight-continuation';
            bar.style.top = `${extraTop + (barCount + idx) * pitch}px`;
            bar.style.height = `${pitch - 6}px`;
            
            // 0時から終了時刻まで表示
            const end = shiftTime.endHour;
            const leftPercent = 0;
            const widthPercent = (end / 24) * 100;
            bar.style.left = `${leftPercent}%`;
            bar.style.width = `${widthPercent}%`;
            
            bar.textContent = `🏖️ ${l.name} 有給 0:00-${formatTime(end)}`;
            bar.dataset.leaveId = l.id;

            // 管理者のみクリック/タップで取り消し可能（夜勤継続分も同じ申請を取り消す）
            if (state.isAdmin) {
                bar.style.cursor = 'pointer';
                bar.title = 'クリックで有給を取り消し';
                // クリック/タップは ganttBody への委譲で処理
                bar._cancelLeave = () => {
                    if (confirm(`${l.name}さんの有給（${formatLeaveDates(l)}）を取り消しますか？\n\n※承認時に削除/上書きされたシフトを元に戻します。`)) {
                        cancelLeaveRequest(l.id);
                    }
                };
            }

            timeline.appendChild(bar);
        });
        barCount += overnightLeaves.length;

        // 休日
        const holidays = approvedHolidays.filter(h => {
            if (h.status !== 'approved') return false;
            if (!(dateStr >= h.startDate && dateStr <= h.endDate)) return false;
            
            // shiftTimesがある場合は、該当日のデータが存在するかチェック（最優先）
            if (h.shiftTimes && Object.keys(h.shiftTimes).length > 0) {
                return !!h.shiftTimes[dateStr];
            }
            // selectedShiftsがある場合は、該当日のシフトが存在するかチェック
            if (h.selectedShifts && h.selectedShifts.length > 0) {
                return h.selectedShifts.some(s => s.date === dateStr);
            }
            // どちらもない場合は従来の期間ベースの表示
            return true;
        });
        
        holidays.forEach((h, idx) => {
            const bar = document.createElement('div');

            // 半休タイプに応じてクラスを設定
            if (h.halfDayType === 'morning') {
                bar.className = 'holiday-bar half-day-bar morning';
            } else if (h.halfDayType === 'afternoon') {
                bar.className = 'holiday-bar half-day-bar afternoon';
            } else {
                bar.className = 'holiday-bar';
            }
            bar.dataset.holidayId = h.id;

            // シフト時間情報を取得（優先順位: shiftTimes[日付] > selectedShifts > 直接プロパティ）
            let shiftTimeInfo = null;
            
            // 1. shiftTimes から日付ごとの時間情報を取得
            if (h.shiftTimes && h.shiftTimes[dateStr]) {
                shiftTimeInfo = h.shiftTimes[dateStr];
            }
            // 2. selectedShifts から該当日の時間情報を取得
            else if (h.selectedShifts && h.selectedShifts.length > 0) {
                const selectedShift = h.selectedShifts.find(s => s.date === dateStr);
                if (selectedShift) {
                    shiftTimeInfo = {
                        startHour: selectedShift.startHour,
                        endHour: selectedShift.endHour,
                        overnight: selectedShift.overnight || false
                    };
                }
            }
            // 3. 直接プロパティから取得（従来の形式）
            else if (h.startHour !== undefined && h.endHour !== undefined) {
                shiftTimeInfo = {
                    startHour: h.startHour,
                    endHour: h.endHour,
                    overnight: h.overnight || false
                };
            }

            // シフト時間情報がある場合は、その時間に合わせて表示
            if (shiftTimeInfo) {
                let start = shiftTimeInfo.startHour;
                let end = shiftTimeInfo.endHour;
                // 夜勤の場合は24時まで表示
                if (shiftTimeInfo.overnight) end = 24;

                const leftPercent = (start / 24) * 100;
                const widthPercent = ((end - start) / 24) * 100;
                bar.style.left = `${leftPercent}%`;
                bar.style.width = `${widthPercent}%`;
            }
            // シフト時間情報がない場合は全幅で表示（従来の動作）

            bar.style.top = `${extraTop + (barCount + idx) * pitch}px`;
            bar.style.height = `${pitch - 6}px`;

            // 時間表示を追加
            let timeText = '';
            if (shiftTimeInfo) {
                if (shiftTimeInfo.overnight) {
                    timeText = ` ${formatTime(shiftTimeInfo.startHour)}-翌${formatTime(shiftTimeInfo.endHour)}`;
                } else {
                    timeText = ` ${formatTime(shiftTimeInfo.startHour)}-${formatTime(shiftTimeInfo.endHour)}`;
                }
            }

            // 半休タイプに応じたラベル
            let label;
            if (h.halfDayType === 'morning') {
                label = `🌅 ${h.name} 午前半休${timeText}`;
            } else if (h.halfDayType === 'afternoon') {
                label = `🌇 ${h.name} 午後半休${timeText}`;
            } else {
                label = `🏠 ${h.name} 休日${timeText}`;
            }
            bar.textContent = label;

            // クリック/タップで削除
            bar.style.cursor = 'pointer';
            const deleteLabel = h.halfDayType ? '半休' : '休日';
            bar.title = `クリックで${deleteLabel}を取り消し`;

            // クリック/タップは ganttBody への委譲で処理
            bar._deleteHoliday = () => {
                const typeLabel = h.halfDayType === 'morning' ? '午前半休' : (h.halfDayType === 'afternoon' ? '午後半休' : '休日');
                if (confirm(`${h.name}さんの${typeLabel}（${h.startDate}）を取り消しますか？`)) {
                    cancelHolidayRequest(h.id);
                }
            };

            timeline.appendChild(bar);
        });
        barCount += holidays.length;
        
        // 夜勤の休日の翌日分を表示
        const overnightHolidays = approvedHolidays.filter(h => {
            if (h.status !== 'approved') return false;
            // 前日の日付を取得
            const prevDate = new Date(dateStr);
            prevDate.setDate(prevDate.getDate() - 1);
            const prevDateStr = formatDate(prevDate);
            
            // 前日が休日期間内かチェック
            if (!(prevDateStr >= h.startDate && prevDateStr <= h.endDate)) return false;
            
            // 前日のシフト時間情報を取得して夜勤かチェック
            let prevShiftTime = null;
            if (h.shiftTimes && h.shiftTimes[prevDateStr]) {
                prevShiftTime = h.shiftTimes[prevDateStr];
            } else if (h.selectedShifts && h.selectedShifts.length > 0) {
                const selectedShift = h.selectedShifts.find(s => s.date === prevDateStr);
                if (selectedShift) {
                    prevShiftTime = {
                        startHour: selectedShift.startHour,
                        endHour: selectedShift.endHour,
                        overnight: selectedShift.overnight || false
                    };
                }
            } else if (h.startHour !== undefined && h.overnight) {
                prevShiftTime = { startHour: h.startHour, endHour: h.endHour, overnight: h.overnight };
            }
            
            return prevShiftTime && prevShiftTime.overnight;
        });
        
        overnightHolidays.forEach((h, idx) => {
            const prevDate = new Date(dateStr);
            prevDate.setDate(prevDate.getDate() - 1);
            const prevDateStr = formatDate(prevDate);
            
            // 前日のシフト時間情報を取得
            let prevShiftTime = null;
            if (h.shiftTimes && h.shiftTimes[prevDateStr]) {
                prevShiftTime = h.shiftTimes[prevDateStr];
            } else if (h.selectedShifts && h.selectedShifts.length > 0) {
                const selectedShift = h.selectedShifts.find(s => s.date === prevDateStr);
                if (selectedShift) {
                    prevShiftTime = {
                        startHour: selectedShift.startHour,
                        endHour: selectedShift.endHour,
                        overnight: selectedShift.overnight || false
                    };
                }
            } else if (h.startHour !== undefined) {
                prevShiftTime = { startHour: h.startHour, endHour: h.endHour, overnight: h.overnight };
            }
            
            if (!prevShiftTime) return;
            
            const bar = document.createElement('div');
            bar.className = 'holiday-bar overnight-continuation';
            bar.style.top = `${extraTop + (barCount + idx) * pitch}px`;
            bar.style.height = `${pitch - 6}px`;
            
            // 0時から終了時刻まで表示
            const end = prevShiftTime.endHour;
            const leftPercent = 0;
            const widthPercent = (end / 24) * 100;
            bar.style.left = `${leftPercent}%`;
            bar.style.width = `${widthPercent}%`;
            
            bar.textContent = `🏠 ${h.name} 休日 0:00-${formatTime(end)}`;
            timeline.appendChild(bar);
        });
        barCount += overnightHolidays.length;

        timeline.style.minHeight = `${Math.max(GANTT_GEO.minH, extraTop + barCount * pitch + GANTT_GEO.bottomPad)}px`;

        row.appendChild(timeline);
        body.appendChild(row);
    }
}

// 現在時刻のタイムライン上の位置（0〜100%）
function nowLeftPercent() {
    const d = new Date();
    return `${((d.getHours() + d.getMinutes() / 60) / 24 * 100).toFixed(3)}%`;
}

// 現在時刻線を更新。通常は style.left の1プロパティだけ触り、日付が変わった時だけフル再描画する
function updateNowLine() {
    const el = document.getElementById('ganttNowLine');
    if (!el) return; // 今日が表示中の週に無い
    if (el.dataset.date !== formatDate(new Date())) { render(); return; }
    el.style.left = nowLeftPercent();
}

let nowLineTimer = null;
function startNowLineTimer() {
    if (nowLineTimer) return;
    // いとの状態も同じ1分刻みで見直す（updateNowLine は今日が表示外だと早戻りするので別に呼ぶ）
    const tick = () => { updateNowLine(); updateItoMood(); };
    nowLineTimer = setInterval(tick, 60 * 1000);
    // iOS はバックグラウンドでタイマーが止まるため、復帰時に再同期する
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') tick();
    });
}

// 表示中の週が今週か
function isCurrentWeekShown() {
    return formatDate(state.currentWeekStart) === formatDate(getWeekStart(new Date()));
}

// 今週表示時、現在の時間帯が見えるよう横スクロールする（横スクロール不要な PC では何もしない）
function scrollGanttToNow() {
    const c = document.querySelector('.gantt-container');
    if (!c || !isCurrentWeekShown() || c.scrollWidth <= c.clientWidth) return;
    // 日付ラベルは sticky なので (現在時 - 1) セル分で現在時刻がラベルの右隣に来る
    c.scrollLeft = Math.max(0, (new Date().getHours() - 1) * getCellWidth());
}

// 自分のシフトカードの日タップ用: その日の行と自分のバーへスクロールし、数秒強調する
function focusGanttOnMyShift(dateStr, name) {
    const c = document.querySelector('.gantt-container');
    const row = document.querySelector(`#ganttBody .gantt-row[data-date="${dateStr}"]`);
    if (!c || !row) return;
    // 自分のバー（夜勤継続 on-/fxo- より開始日のバーを優先）
    const mine = Array.from(row.querySelectorAll('.shift-bar')).filter(b => b._shiftData && b._shiftData.name === name);
    const primary = mine.find(b => !b._shiftData.isOvernightContinuation) || mine[0];

    // 縦: sticky ヘッダーの高さ分を引いて行が隠れないようにする
    const header = c.querySelector('.gantt-header');
    const top = row.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop - (header ? header.offsetHeight : 0);
    // 横: scrollGanttToNow と同じく (開始時 - 1) セル分で、sticky な日付ラベルの右隣に来る
    let left = c.scrollLeft;
    if (primary && c.scrollWidth > c.clientWidth) {
        left = Math.max(0, (Math.floor(primary._shiftData.startHour) - 1) * getCellWidth());
    }
    c.scrollTo({ top: Math.max(0, top), left, behavior: 'smooth' });

    // 強調: 行は薄く、バーは点滅。再描画で消えるが一時的な目印なので問題ない
    row.classList.add('focus-row');
    mine.forEach(b => b.classList.add('focus-flash'));
    setTimeout(() => {
        row.classList.remove('focus-row');
        mine.forEach(b => b.classList.remove('focus-flash'));
    }, 3000);
}

// セルの実際の幅を取得する関数
function getCellWidth() {
    const hourCell = document.querySelector('.hour-cell');
    if (hourCell) {
        return hourCell.getBoundingClientRect().width;
    }
    // デフォルト値（フォールバック）
    return window.innerWidth <= 768 ? 38 : 50;
}

// タッチイベントかどうかを判定
let touchMoved = false;

// シフトバー作成（パーセントベースで位置計算）
function createShiftBar(s, lvl) {
    const bar = document.createElement('div');

    // 休日上書きの場合は休日バーとして表示
    if (s.isDayOff) {
        bar.className = 'shift-bar day-off-bar';
        bar.dataset.id = s.id;
        // 元のシフト時間帯に合わせて表示
        let start = s.startHour, end = s.endHour;
        if (s.overnight) end = 24;
        const leftPercent = (start / 24) * 100;
        const widthPercent = ((end - start) / 24) * 100;
        bar.style.left = `${leftPercent}%`;
        bar.style.width = `${widthPercent}%`;
        bar.style.top = `${GANTT_GEO.barTop + lvl * GANTT_GEO.pitch}px`;
        bar.style.height = `${GANTT_GEO.barH}px`;
        bar.style.background = 'linear-gradient(135deg, #9ca3af, #6b7280)';
        bar.style.opacity = '0.8';
        bar.innerHTML = `<span class="shift-name">🏖️ ${s.name} 休日</span>`;
        bar.title = 'この日のみ休日（単日変更）';

        // タップ・クリックの処理は ganttBody への委譲で行う（管理者のみ）
        bar._shiftData = s;

        return bar;
    }

    let cls = 'shift-bar';
    if (s.isFixed) cls += ' fixed';
    if (s.overnight && !s.isOvernightContinuation) cls += ' overnight';
    bar.className = cls;
    bar.dataset.id = s.id;

    // パーセントベースで位置を計算（24時間 = 100%）
    let start = s.startHour, end = s.endHour;
    if (s.overnight && !s.isOvernightContinuation) end = 24;

    const leftPercent = (start / 24) * 100;
    const widthPercent = ((end - start) / 24) * 100;

    bar.style.left = `${leftPercent}%`;
    bar.style.width = `${widthPercent}%`;
    bar.style.top = `${GANTT_GEO.barTop + lvl * GANTT_GEO.pitch}px`;
    bar.style.height = `${GANTT_GEO.barH}px`;
    // 色が正しく設定されているか確認し、不正な場合はデフォルト色を使用
    const shiftColor = (s.color && s.color.startsWith('#') && s.color.length >= 4) ? s.color : '#6366f1';
    bar.style.background = `linear-gradient(135deg, ${shiftColor}, ${adjustColor(shiftColor, -35)})`;

    let icons = '';
    if (s.changeHistory) icons += '<span class="change-icon" title="シフト変更あり">📝</span>';
    if (s.swapHistory) icons += '<span class="swap-icon" title="シフト交代あり">🤝</span>';
    if (s.hasOverride) icons += '<span class="override-icon" title="この日のみ変更">✏️</span>';
    if (s.isFixed && !s.hasOverride) icons += '<span class="fixed-icon">🔁</span>';
    if (s.overnight && !s.isOvernightContinuation) icons += '<span class="overnight-icon">🌙</span>';
    if (s.isOvernightContinuation) icons += '<span class="overnight-icon">→</span>';
    // 臨時シフト判定（イベント日のシフトにバッジを付ける）
    if (!s.isFixed && s.date && isSpecialEventDate(s.date)) {
        icons += '<span class="temporary-badge" title="臨時シフト">臨時</span>';
        bar.classList.add('temporary-shift');
    }

    let time = s.overnight && !s.isOvernightContinuation ? `${formatTime(s.startHour)}-翌${formatTime(s.endHour)}` :
        s.isOvernightContinuation ? `〜${formatTime(s.endHour)}` : `${formatTime(s.startHour)}-${formatTime(s.endHour)}`;

    // 全バーに名前＋時刻のツールチップ（狭いバーで時刻バッジが畳まれても読める）
    bar.title = `${s.name}  ${time}`;
    // コンテナクエリ非対応ブラウザ向け: 2h以下のバーに narrow を付与（CSS 側 @supports not で使用）
    if (end - start <= 2) bar.classList.add('narrow');

    // 変更履歴がある場合はツールチップに表示
    if (s.changeHistory) {
        const h = s.changeHistory;
        bar.title += `\n変更前: ${h.previousDate} ${formatTime(h.previousStartHour)}-${formatTime(h.previousEndHour)}\n理由: ${h.reason}`;
        bar.classList.add('changed');
    }

    // 交代履歴がある場合はツールチップに表示
    if (s.swapHistory) {
        const h = s.swapHistory;
        bar.title += `\n交代前: ${h.previousName} → 交代後: ${h.newName}`;
        bar.classList.add('swapped');
    }

    // 業務内容（タスク）セグメントの描画
    let tasks = s.tasks || [];
    // 固定シフトの場合、元のfixedShiftからタスクを取得
    if (s.isFixed && !tasks.length) {
        const parts = s.id.split('-');
        const originalId = parts[1];
        const original = state.fixedShifts.find(function(f) { return f.id === originalId; });
        if (original && original.tasks && original.tasks.length > 0) {
            tasks = original.tasks;
        }
    }
    // 夜勤継続の場合、元のシフトからタスクを取得
    if (s.isOvernightContinuation && !tasks.length) {
        const origId = s.id.replace('on-', '').replace('fxo-', '');
        const origShift = state.shifts.find(function(x) { return x.id === origId; });
        if (origShift && origShift.tasks && origShift.tasks.length > 0) {
            tasks = origShift.tasks;
        }
    }

    if (tasks.length > 0) {
        bar.classList.add('has-tasks');
        bar.style.height = `${GANTT_GEO.barHTasks}px`;
        var shiftDuration = end - start;
        var headerHTML = '<div class="shift-bar-header">' + icons + '<span class="shift-name">' + s.name + '</span><span class="shift-time">' + time + '</span></div>';
        var tasksHTML = '<div class="shift-bar-tasks">';
        var sortedTasks = tasks.slice().sort(function(a, b) { return a.startHour - b.startHour; });
        // 夜勤継続バーの場合、タスク時間を-24して0時基準に調整
        var isOvernightCont = s.isOvernightContinuation;
        sortedTasks.forEach(function(t) {
            var taskStart = t.startHour;
            var taskEnd = t.endHour;
            if (isOvernightCont) {
                taskStart = taskStart >= 24 ? taskStart - 24 : taskStart;
                taskEnd = taskEnd >= 24 ? taskEnd - 24 : taskEnd;
            }
            var tStart = Math.max(taskStart, start);
            var tEnd = Math.min(taskEnd, end);
            if (tStart >= tEnd) return;
            var tLeftPct = ((tStart - start) / shiftDuration) * 100;
            var tWidthPct = ((tEnd - tStart) / shiftDuration) * 100;
            var tColor = t.color || '#10b981';
            tasksHTML += '<div class="task-segment" style="left:' + tLeftPct + '%;width:' + tWidthPct + '%;background:' + tColor + ';" title="' + t.name + ' (' + formatTaskTime(t.startHour) + '～' + formatTaskTime(t.endHour) + ')"><span class="task-segment-name">' + t.name + '</span></div>';
        });
        tasksHTML += '</div>';
        bar.innerHTML = headerHTML + tasksHTML;
    } else {
        bar.innerHTML = icons + '<span class="shift-name">' + s.name + '</span><span class="shift-time">' + time + '</span>';
    }

    // クリック・タップの処理は ganttBody への委譲で行う（管理者のみ）
    bar._shiftData = s;

    return bar;
}

// シフト詳細ポップオーバーを表示
function showShiftPopover(s, event, barElement = null) {
    const popover = document.getElementById('shiftPopover');

    // シフト情報を取得（固定シフトや夜勤継続の場合は元のシフトを取得）
    let displayShift = s;
    if (s.isFixed) {
        const parts = s.id.split('-');
        const originalId = parts[1];
        const original = state.fixedShifts.find(f => f.id === originalId);
        if (original) {
            displayShift = { ...original, date: s.date, isFixed: true, hasOverride: s.hasOverride, overrideId: s.overrideId, isDayOff: s.isDayOff };
        }
    } else if (s.isOvernightContinuation && s.id.startsWith('on-')) {
        const originalId = s.id.replace('on-', '');
        const original = state.shifts.find(x => x.id === originalId);
        if (original) {
            displayShift = original;
        }
    }

    state.currentPopoverShift = s;

    // ポップオーバーの内容を更新
    document.getElementById('popoverName').textContent = displayShift.name;

    // 日付表示
    const dateObj = new Date(displayShift.date || s.date);
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    const dateStr = `${dateObj.getMonth() + 1}月${dateObj.getDate()}日（${dayNames[dateObj.getDay()]}）`;
    document.getElementById('popoverDate').textContent = dateStr;

    // 時間表示
    let timeStr;
    if (s.isDayOff) {
        timeStr = '🏖️ この日は休日';
    } else if (displayShift.overnight && !s.isOvernightContinuation) {
        timeStr = `${formatTime(displayShift.startHour)} 〜 翌${formatTime(displayShift.endHour)}`;
    } else if (s.isOvernightContinuation) {
        timeStr = `0:00 〜 ${formatTime(displayShift.endHour)}（前日からの継続）`;
    } else {
        timeStr = `${formatTime(displayShift.startHour)} 〜 ${formatTime(displayShift.endHour)}`;
    }
    document.getElementById('popoverTime').textContent = timeStr;

    // 時給とこの日の給与（店長と担当者が管理者モードの時だけ）
    laborFillPopover(displayShift.name, s);

    // タイプ表示
    document.getElementById('popoverOvernightRow').style.display =
        (displayShift.overnight && !s.isOvernightContinuation) ? 'flex' : 'none';
    document.getElementById('popoverFixedRow').style.display = s.isFixed ? 'flex' : 'none';

    // 単日変更表示
    const overrideRow = document.getElementById('popoverOverrideRow');
    // 「前日から開始」で作られた通常シフトか（夜勤明けの継続バーは元のシフトで判定）
    const prevDayMove = !s.isFixed ? findPrevDayMoveOverride(displayShift) : null;
    if (overrideRow) {
        overrideRow.style.display = (s.hasOverride || prevDayMove) ? 'flex' : 'none';
        const overrideBadge = overrideRow.querySelector('.override-badge');
        if (overrideBadge) {
            overrideBadge.textContent = prevDayMove ? '📝 この日のみ変更済み（前日から開始）'
                : (s.isDayOff ? '🏖️ この日のみ休日' : '📝 この日のみ変更済み');
        }
    }

    // 「この日のみ変更」ボタンの表示制御（固定シフトの場合のみ表示）
    const overrideBtn = document.getElementById('popoverOverrideBtn');
    if (overrideBtn) {
        overrideBtn.style.display = (s.isFixed || prevDayMove) ? 'inline-block' : 'none';
        // すでに上書きがある場合はボタンテキストを変更
        if (s.hasOverride || prevDayMove) {
            overrideBtn.textContent = '📝 単日変更を編集';
        } else {
            overrideBtn.textContent = '📝 この日のみ変更';
        }
    }

    // 「有給」ボタン行の表示制御（管理者のみ。休日上書き表示中は不可）
    const paidLeaveRow = document.getElementById('popoverPaidLeaveRow');
    if (paidLeaveRow) {
        paidLeaveRow.style.display = (state.isAdmin && !s.isDayOff) ? 'flex' : 'none';
    }

    // 変更履歴表示
    if (displayShift.changeHistory) {
        document.getElementById('popoverChangeRow').style.display = 'flex';
        const h = displayShift.changeHistory;
        document.getElementById('popoverChangeInfo').textContent =
            `${h.previousDate} ${formatTime(h.previousStartHour)}-${formatTime(h.previousEndHour)}から変更`;
    } else {
        document.getElementById('popoverChangeRow').style.display = 'none';
    }

    // 交代履歴表示
    if (displayShift.swapHistory) {
        document.getElementById('popoverSwapRow').style.display = 'flex';
        const h = displayShift.swapHistory;
        document.getElementById('popoverSwapInfo').textContent = `${h.previousName} → ${h.newName}`;
    } else {
        document.getElementById('popoverSwapRow').style.display = 'none';
    }

    // ポップオーバーの位置を計算
    // バー要素を取得（直接渡されたか、イベントから取得）
    let bar = barElement;
    if (!bar && event && event.target) {
        bar = event.target.closest ? event.target.closest('.shift-bar') : event.target;
    }

    const popoverWidth = 300;
    const popoverHeight = 280;
    let left, top;

    if (bar && bar.getBoundingClientRect) {
        const rect = bar.getBoundingClientRect();
        left = rect.left + (rect.width / 2) - (popoverWidth / 2);
        top = rect.bottom + 10;

        // 画面からはみ出さないように調整
        if (top + popoverHeight > window.innerHeight - 10) {
            top = rect.top - popoverHeight - 10;
        }
    } else if (event && (event.clientX !== undefined)) {
        // タッチイベントの場合、タッチ位置を基準に配置
        left = event.clientX - (popoverWidth / 2);
        top = event.clientY + 20;
    } else {
        // フォールバック：画面中央
        left = (window.innerWidth - popoverWidth) / 2;
        top = (window.innerHeight - popoverHeight) / 2;
    }

    // 左右のはみ出し調整
    if (left < 10) left = 10;
    if (left + popoverWidth > window.innerWidth - 10) {
        left = window.innerWidth - popoverWidth - 10;
    }

    // 上下のはみ出し調整
    if (top < 10) top = 10;
    if (top + popoverHeight > window.innerHeight - 10) {
        top = window.innerHeight - popoverHeight - 10;
    }

    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
    popover.classList.add('active');
}

// ポップオーバーを閉じる
function closeShiftPopover() {
    const popover = document.getElementById('shiftPopover');
    popover.classList.remove('active');
    state.currentPopoverShift = null;
}

// 変更履歴モーダル表示
function showChangeHistoryModal(s) {
    const h = s.changeHistory;
    const result = confirm(
        `📝 シフト変更履歴\n\n` +
        `【変更前】\n日付: ${h.previousDate}\n時間: ${formatTime(h.previousStartHour)}〜${formatTime(h.previousEndHour)}\n\n` +
        `【変更後（現在）】\n日付: ${s.date}\n時間: ${formatTime(s.startHour)}〜${formatTime(s.endHour)}\n\n` +
        `理由: ${h.reason}\n\n` +
        `「OK」で編集画面を開きます`
    );
    if (result) openEditShiftModal(s);
}

// 交代履歴モーダル表示
function showSwapHistoryModal(s) {
    const h = s.swapHistory;
    const result = confirm(
        `🤝 シフト交代履歴\n\n` +
        `【交代前】\n担当者: ${h.previousName}\n\n` +
        `【交代後（現在）】\n担当者: ${h.newName}\n\n` +
        `メッセージ: ${h.message || 'なし'}\n\n` +
        `「OK」で編集画面を開きます`
    );
    if (result) openEditShiftModal(s);
}

function adjustColor(hex, amt) {
    // 色が正しくない場合はデフォルト色を使用
    if (!hex || typeof hex !== 'string' || !hex.startsWith('#') || hex.length < 4) {
        hex = '#6366f1';
    }
    try {
        const n = parseInt(hex.slice(1), 16);
        if (isNaN(n)) return '#6366f1';
        const r = Math.min(255, Math.max(0, (n >> 16) + amt));
        const g = Math.min(255, Math.max(0, ((n >> 8) & 0xFF) + amt));
        const b = Math.min(255, Math.max(0, (n & 0xFF) + amt));
        return `#${(1 << 24 | r << 16 | g << 8 | b).toString(16).slice(1)}`;
    } catch (e) {
        return '#6366f1';
    }
}

// 凡例
function renderLegend() {
    const el = document.getElementById('legendItems');
    const colors = getNameColors();
    if (!Object.keys(colors).length) { el.innerHTML = '<span style="color:var(--text-muted)">シフトを追加すると担当者が表示されます</span>'; return; }
    el.innerHTML = '';
    Object.entries(colors).forEach(([n, c]) => {
        const d = document.createElement('div');
        d.className = 'legend-item';
        d.innerHTML = `<span class="legend-color" style="background:${c}"></span><span>${n}</span>`;
        el.appendChild(d);
    });
}

// 期間表示
function updatePeriodDisplay() {
    const s = new Date(state.currentWeekStart), e = new Date(s);
    e.setDate(e.getDate() + 6);
    const sm = s.getMonth() + 1, sd = s.getDate(), em = e.getMonth() + 1, ed = e.getDate();
    const text = sm === em ? `${s.getFullYear()}年${sm}月${sd}日 〜 ${ed}日` : `${s.getFullYear()}年${sm}月${sd}日 〜 ${em}月${ed}日`;
    // 期間表示は表の上下にあるので両方更新する（#currentPeriod は PDF タイトル用に上側へ残してある）
    document.querySelectorAll('.current-period').forEach(el => { el.textContent = text; });
    const cur = isCurrentWeekShown();
    document.querySelectorAll('[data-week-nav="today"]').forEach(b => {
        b.disabled = cur;
        b.classList.toggle('is-current', cur);
    });
}

// メッセージバー
// 現在の役割で見えるべきメッセージか判定
// 管理者宛（to === '管理者'）のメッセージはスタッフモードでは非表示
function isMessageVisibleInCurrentRole(m) {
    if (m.to === '管理者' && !state.isAdmin) return false;
    return true;
}

function updateMessageBar() {
    const unreadCount = state.messages.filter(m => !m.read && isMessageVisibleInCurrentRole(m)).length;
    const swapCount = state.swapRequests.filter(r => r.status === 'pending').length;
    const cnt = unreadCount + swapCount;
    const bar = document.getElementById('messageBar'), num = document.getElementById('messageCount');
    if (cnt > 0) { bar.style.display = 'flex'; num.textContent = cnt; }
    else bar.style.display = 'none';
}

// CRUD操作
function addShift(d) { const s = { id: Date.now().toString(), ...d }; state.shifts.push(s); saveToFirebase('shifts', state.shifts); trackUsage('add_shift', d.name); return s.id; }

// ========================================
// シフト内タスク（業務内容）管理
// ========================================
let currentTaskShiftId = null;
let currentTaskShiftType = null;
let selectedTaskColor = '#10b981';
let editingTaskId = null;

function getShiftForTask(shiftId) {
    let shift = state.shifts.find(s => s.id === shiftId);
    if (shift) return { shift, type: 'normal' };
    shift = state.fixedShifts.find(s => s.id === shiftId);
    if (shift) return { shift, type: 'fixed' };
    return null;
}

function getActualShiftId(popoverShift) {
    if (popoverShift.isFixed) {
        const parts = popoverShift.id.split('-');
        return { id: parts[1], type: 'fixed', date: popoverShift.date };
    } else if (popoverShift.isOvernightContinuation) {
        const originalId = popoverShift.id.replace('on-', '');
        return { id: originalId, type: 'normal', date: popoverShift.date };
    }
    return { id: popoverShift.id, type: 'normal', date: popoverShift.date };
}

function addTaskToShift(shiftId, shiftType, task) {
    const arr = shiftType === 'fixed' ? state.fixedShifts : state.shifts;
    const idx = arr.findIndex(s => s.id === shiftId);
    if (idx < 0) return;
    if (!arr[idx].tasks) arr[idx].tasks = [];
    task.id = Date.now().toString() + '-' + Math.random().toString(36).substr(2, 5);
    arr[idx].tasks.push(task);
    saveToFirebase(shiftType === 'fixed' ? 'fixedShifts' : 'shifts', arr);
    render();
}

function updateTaskInShift(shiftId, shiftType, taskId, updates) {
    const arr = shiftType === 'fixed' ? state.fixedShifts : state.shifts;
    const idx = arr.findIndex(s => s.id === shiftId);
    if (idx < 0) return;
    if (!arr[idx].tasks) return;
    const tIdx = arr[idx].tasks.findIndex(t => t.id === taskId);
    if (tIdx < 0) return;
    arr[idx].tasks[tIdx] = { ...arr[idx].tasks[tIdx], ...updates };
    saveToFirebase(shiftType === 'fixed' ? 'fixedShifts' : 'shifts', arr);
    render();
}

function deleteTaskFromShift(shiftId, shiftType, taskId) {
    const arr = shiftType === 'fixed' ? state.fixedShifts : state.shifts;
    const idx = arr.findIndex(s => s.id === shiftId);
    if (idx < 0) return;
    if (!arr[idx].tasks) return;
    arr[idx].tasks = arr[idx].tasks.filter(t => t.id !== taskId);
    saveToFirebase(shiftType === 'fixed' ? 'fixedShifts' : 'shifts', arr);
    render();
}

function openTaskModal(popoverShift) {
    const actual = getActualShiftId(popoverShift);
    currentTaskShiftId = actual.id;
    currentTaskShiftType = actual.type;
    editingTaskId = null;
    selectedTaskColor = '#10b981';

    const result = getShiftForTask(actual.id);
    if (!result) { alert('シフトが見つかりません'); return; }
    const shift = result.shift;

    const infoEl = document.getElementById('taskShiftInfoText');
    const timeStr = shift.overnight ?
        formatTime(shift.startHour) + '～翌' + formatTime(shift.endHour) :
        formatTime(shift.startHour) + '～' + formatTime(shift.endHour);
    infoEl.textContent = shift.name + ' | ' + timeStr;

    populateTaskTimeSelects(shift.startHour, shift.overnight ? 24 + shift.endHour : shift.endHour);

    document.querySelectorAll('#taskColorPicker .task-color-option').forEach(function(btn) {
        btn.classList.toggle('selected', btn.dataset.color === selectedTaskColor);
    });

    document.getElementById('taskName').value = '';
    document.getElementById('addTaskBtn').textContent = '追加';

    renderTaskList();
    openModal(document.getElementById('taskModalOverlay'));
}

function populateTaskTimeSelects(shiftStart, shiftEnd) {
    var startSel = document.getElementById('taskStartHour');
    var endSel = document.getElementById('taskEndHour');
    startSel.innerHTML = '';
    endSel.innerHTML = '';

    // シフト時間に縛られず、0:00～翌12:00までの全時間帯を選択可能にする
    var rangeStart = 0;
    var rangeEnd = 36; // 翌12:00まで

    var defaultStartIdx = -1;
    var defaultEndIdx = -1;
    var startCount = 0;
    var endCount = 0;

    for (var h = rangeStart; h <= rangeEnd; h += 0.25) {
        var displayH = h >= 24 ? h - 24 : h;
        var prefix = h >= 24 ? '翌' : '';
        var hh = Math.floor(displayH);
        var mm = String(Math.round((displayH - hh) * 60)).padStart(2, '0');
        var label = prefix + hh + ':' + mm;

        if (h < rangeEnd) {
            var opt1 = document.createElement('option');
            opt1.value = h;
            opt1.textContent = label;
            startSel.appendChild(opt1);
            if (h === shiftStart) defaultStartIdx = startCount;
            startCount++;
        }
        if (h > rangeStart) {
            var opt2 = document.createElement('option');
            opt2.value = h;
            opt2.textContent = label;
            endSel.appendChild(opt2);
            if (h === shiftEnd) defaultEndIdx = endCount;
            endCount++;
        }
    }

    // デフォルト選択：シフト開始時間を初期値にする
    if (defaultStartIdx >= 0) {
        startSel.selectedIndex = defaultStartIdx;
    }
    // デフォルト選択：シフト開始＋1.5時間 or シフト終了時間
    if (defaultEndIdx >= 0) {
        endSel.selectedIndex = Math.min(defaultEndIdx, endSel.options.length - 1);
    } else if (endSel.options.length > 0) {
        // シフト開始から6つ先（15分刻みで1.5時間後）をデフォルトに
        var targetEndIdx = (defaultStartIdx >= 0 ? defaultStartIdx + 6 : 5);
        endSel.selectedIndex = Math.min(targetEndIdx, endSel.options.length - 1);
    }
}

function renderTaskList() {
    var listEl = document.getElementById('taskList');
    var result = getShiftForTask(currentTaskShiftId);
    if (!result) { listEl.innerHTML = ''; return; }

    var tasks = result.shift.tasks || [];
    if (tasks.length === 0) {
        listEl.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:16px;font-size:0.9rem;">まだ業務内容が登録されていません</div>';
        return;
    }

    var sorted = tasks.slice().sort(function(a, b) { return a.startHour - b.startHour; });

    listEl.innerHTML = sorted.map(function(t) {
        var startStr = formatTaskTime(t.startHour);
        var endStr = formatTaskTime(t.endHour);
        return '<div class="task-list-item" style="border-left-color:' + (t.color || '#10b981') + ';">' +
            '<div class="task-item-info">' +
            '<div class="task-item-name">' + escapeHtmlTask(t.name) + '</div>' +
            '<div class="task-item-time">' + startStr + ' ～ ' + endStr + '</div>' +
            '</div>' +
            '<div class="task-item-actions">' +
            '<button class="task-edit-btn" onclick="startEditTask(\'' + t.id + '\')">✏️</button>' +
            '<button class="task-delete-btn" onclick="confirmDeleteTask(\'' + t.id + '\')">🗑️</button>' +
            '</div></div>';
    }).join('');
}

function formatTaskTime(h) {
    var displayH = h >= 24 ? h - 24 : h;
    var prefix = h >= 24 ? '翌' : '';
    var hh = Math.floor(displayH);
    var mm = String(Math.round((displayH - hh) * 60)).padStart(2, '0');
    return prefix + hh + ':' + mm;
}

function escapeHtmlTask(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function startEditTask(taskId) {
    var result = getShiftForTask(currentTaskShiftId);
    if (!result) return;
    var task = (result.shift.tasks || []).find(function(t) { return t.id === taskId; });
    if (!task) return;

    editingTaskId = taskId;
    document.getElementById('taskName').value = task.name;
    document.getElementById('taskStartHour').value = task.startHour;
    document.getElementById('taskEndHour').value = task.endHour;
    selectedTaskColor = task.color || '#10b981';

    document.querySelectorAll('#taskColorPicker .task-color-option').forEach(function(btn) {
        btn.classList.toggle('selected', btn.dataset.color === selectedTaskColor);
    });
    document.getElementById('addTaskBtn').textContent = '更新';
}

function confirmDeleteTask(taskId) {
    if (confirm('この業務を削除しますか？')) {
        deleteTaskFromShift(currentTaskShiftId, currentTaskShiftType, taskId);
        renderTaskList();
    }
}

function handleAddOrUpdateTask() {
    var name = document.getElementById('taskName').value.trim();
    var startHour = parseFloat(document.getElementById('taskStartHour').value);
    var endHour = parseFloat(document.getElementById('taskEndHour').value);

    if (!name) { alert('業務名を入力してください'); return; }
    if (startHour >= endHour) { alert('終了時刻は開始時刻より後にしてください'); return; }

    var taskData = { name: name, startHour: startHour, endHour: endHour, color: selectedTaskColor };

    if (editingTaskId) {
        updateTaskInShift(currentTaskShiftId, currentTaskShiftType, editingTaskId, taskData);
        editingTaskId = null;
        document.getElementById('addTaskBtn').textContent = '追加';
    } else {
        addTaskToShift(currentTaskShiftId, currentTaskShiftType, taskData);
    }

    document.getElementById('taskName').value = '';
    renderTaskList();
}
function updateShift(id, d) { const i = state.shifts.findIndex(s => s.id === id); if (i >= 0) { state.shifts[i] = { ...state.shifts[i], ...d }; saveToFirebase('shifts', state.shifts); trackUsage('edit_shift', d.name || state.shifts[i]?.name); } }
function addFixedShift(d) { 
    const s = { 
        id: Date.now().toString(), 
        dayOfWeek: getDayOfWeek(d.date), 
        name: d.name,
        startHour: d.startHour,
        endHour: d.endHour,
        color: d.color,
        overnight: d.overnight,
        startDate: d.fixedStartDate || null,
        endDate: d.fixedEndDate || null,
        createdAt: new Date().toISOString()
    }; 
    state.fixedShifts.push(s); 
    saveToFirebase('fixedShifts', state.fixedShifts); 
    trackUsage('add_shift', d.name); 
}
function deleteShift(id) {
    const shift = state.shifts.find(s => s.id === id);
    state.shifts = state.shifts.filter(s => s.id !== id);
    saveToFirebase('shifts', state.shifts);
    // 「前日から開始」で作ったシフトを直接消した時は、元の日の上書きをただの休日に戻す
    // （固定シフトが勝手に復活しないようにする）
    if (shift && shift.movedFromOverrideId) {
        const i = state.shiftOverrides.findIndex(o => o.id === shift.movedFromOverrideId && o.movedShiftId === id);
        if (i >= 0) {
            state.shiftOverrides[i] = { ...state.shiftOverrides[i], startsPrevDay: false, movedShiftId: null, updatedAt: new Date().toISOString() };
            saveToFirebase('shiftOverrides', state.shiftOverrides);
        }
    }
    trackUsage('delete_shift', shift?.name);
}
function deleteFixedShift(id) { const shift = state.fixedShifts.find(s => s.id === id); state.fixedShifts = state.fixedShifts.filter(s => s.id !== id); saveToFirebase('fixedShifts', state.fixedShifts); trackUsage('delete_shift', shift?.name); }
function updateFixedShift(id, d) {
    const i = state.fixedShifts.findIndex(s => s.id === id);
    if (i >= 0) {
        const updated = { 
            ...state.fixedShifts[i], 
            name: d.name,
            startHour: d.startHour,
            endHour: d.endHour,
            color: d.color,
            overnight: d.overnight,
            dayOfWeek: getDayOfWeek(d.date),
            updatedAt: new Date().toISOString()
        };
        // 有効期間が指定されている場合のみ更新
        if (d.fixedStartDate !== undefined) updated.startDate = d.fixedStartDate;
        if (d.fixedEndDate !== undefined) updated.endDate = d.fixedEndDate;
        state.fixedShifts[i] = updated;
        saveToFirebase('fixedShifts', state.fixedShifts);
        trackUsage('edit_shift', d.name);
    }
}

// 単日上書き CRUD操作
function addShiftOverride(d) {
    const override = { id: Date.now().toString(), createdAt: new Date().toISOString(), ...d };
    state.shiftOverrides.push(override);
    saveToFirebase('shiftOverrides', state.shiftOverrides);
}

function updateShiftOverride(id, d) {
    const i = state.shiftOverrides.findIndex(o => o.id === id);
    if (i >= 0) {
        state.shiftOverrides[i] = { ...state.shiftOverrides[i], ...d, updatedAt: new Date().toISOString() };
        saveToFirebase('shiftOverrides', state.shiftOverrides);
    }
}

function deleteShiftOverride(id) {
    state.shiftOverrides = state.shiftOverrides.filter(o => o.id !== id);
    saveToFirebase('shiftOverrides', state.shiftOverrides);
}
// 「前日から開始」の単日上書きが有効か（前日に置いた通常シフトが実在する時だけ true）。
// true の間は元の日の固定シフトを休日バーも出さずに隠す
function isPrevDayMoveActive(override) {
    return !!(override && override.startsPrevDay && override.movedShiftId &&
        state.shifts.some(x => x.id === override.movedShiftId));
}
// 通常シフトが「前日から開始」で作られたものなら、結び付いた単日上書きを返す。なければ null
function findPrevDayMoveOverride(shift) {
    if (!shift || !shift.movedFromOverrideId) return null;
    return state.shiftOverrides.find(o => o.id === shift.movedFromOverrideId && o.movedShiftId === shift.id) || null;
}
// 同じ人の勤務が重なるか調べ、重なる相手を「12/1 9:00-17:00」の形で返す（無ければ空配列）。
// isSelf には、比べる対象から外すもの（編集中のシフト自身）を判定する関数を渡す
function findShiftOverlaps(name, dateStr, startHour, endHour, overnight, isSelf) {
    const index = buildShiftIndex();
    const found = [];
    const check = (d, from, to) => {
        collectDayShifts(d, index).forEach(o => {
            if (o.name !== name || o.isDayOff) return;
            if (isSelf && isSelf(o)) return;
            const oEnd = (o.overnight && !o.isOvernightContinuation) ? 24 : o.endHour;
            if (o.startHour < to && from < oEnd) {
                const p = d.split('-');
                const label = `${parseInt(p[1], 10)}/${parseInt(p[2], 10)} ` + (o.isOvernightContinuation
                    ? `〜${formatTime(o.endHour)}（前日からの夜勤）`
                    : `${formatTime(o.startHour)}-${o.overnight ? '翌' : ''}${formatTime(o.endHour)}`);
                if (!found.includes(label)) found.push(label);
            }
        });
    };
    check(dateStr, startHour, overnight ? 24 : endHour);
    if (overnight) {
        const next = spParseDate(dateStr);
        next.setDate(next.getDate() + 1);
        check(formatDate(next), 0, endHour);
    }
    return found;
}
// シフトID（通常シフトのID、または固定シフトの仮想ID `fx-{固定ID}-{日付}`）から、その日のシフト内容を引く。
// 固定シフトはその日の単日上書きがあれば上書き後の時間を返す。見つからなければ null
function resolveShiftRef(shiftId) {
    if (!shiftId) return null;
    if (shiftId.startsWith('fx-')) {
        const parts = shiftId.split('-');
        const fixedId = parts[1];
        const date = parts.slice(2).join('-');
        const fixed = state.fixedShifts.find(f => f.id === fixedId);
        if (!fixed) return null;
        const override = state.shiftOverrides.find(o => o.fixedShiftId === fixedId && o.date === date) || null;
        const src = (override && !override.isDayOff) ? override : fixed;
        return { isFixed: true, fixed, override, name: fixed.name, date, startHour: src.startHour, endHour: src.endHour, overnight: !!src.overnight };
    }
    const shift = state.shifts.find(x => x.id === shiftId);
    if (!shift) return null;
    return { isFixed: false, shift, name: shift.name, date: shift.date, startHour: shift.startHour, endHour: shift.endHour, overnight: !!shift.overnight };
}

function addChangeRequest(d) {
    const r = { id: Date.now().toString(), status: 'pending', createdAt: new Date().toISOString(), ...d };
    state.changeRequests.push(r);
    saveToFirebase('changeRequests', state.changeRequests);
    trackUsage('request_change', d.applicant);

    // シフトの持ち主と管理者にメッセージを送信
    const shift = resolveShiftRef(d.originalShiftId);
    if (shift) {
        const title = '🔄 シフト変更申請';
        const content = `${d.applicant}さんからシフト変更申請がありました。\nシフト: ${shift.date} ${formatTime(shift.startHour)}-${formatTime(shift.endHour)}\n変更後: ${d.newDate} ${formatTime(d.newStartHour)}-${formatTime(d.newEndHour)}\n理由: ${d.reason}`;

        // シフトの持ち主に通知（申請者と異なる場合）
        if (shift.name !== d.applicant) {
            state.messages.push({ id: Date.now().toString() + '_owner', to: shift.name, from: d.applicant, title, content, createdAt: new Date().toISOString(), read: false });
        }

        // 管理者に通知
        state.messages.push({ id: Date.now().toString() + '_admin', to: '管理者', from: d.applicant, title, content, createdAt: new Date().toISOString(), read: false });

        saveToFirebase('messages', state.messages);
    }
}

// 有給申請（互換性維持用の単一関数）
function addLeaveRequest(d) { 
    const r = { id: Date.now().toString(), status: 'pending', createdAt: new Date().toISOString(), ...d }; 
    state.leaveRequests.push(r); 
    saveToFirebase('leaveRequests', state.leaveRequests); 
    trackUsage('request_leave', d.name); 
}

// 複数シフトの有給申請
function addLeaveRequestMultiple(name, selectedShifts) {
    const shiftsInfo = selectedShifts.map(s => ({
        date: s.date,
        startHour: s.startHour,
        endHour: s.endHour,
        overnight: s.overnight || false,
        isFixed: s.isFixed || false,
        fixedShiftId: s.fixedShiftId || null
    }));
    
    // 日付でソート
    shiftsInfo.sort((a, b) => a.date.localeCompare(b.date));
    
    // 開始日と終了日を取得
    const startDate = shiftsInfo[0].date;
    const endDate = shiftsInfo[shiftsInfo.length - 1].date;
    
    const r = {
        id: Date.now().toString(),
        status: 'pending',
        createdAt: new Date().toISOString(),
        name: name,
        startDate: startDate,
        endDate: endDate,
        selectedShifts: shiftsInfo,
        reason: '有給休暇'
    };
    
    state.leaveRequests.push(r);
    saveToFirebase('leaveRequests', state.leaveRequests);
    trackUsage('request_leave', name);
    
    // 管理者に通知
    const title = '🏖️ 有給申請';
    const shiftDates = shiftsInfo.map(s => {
        const d = new Date(s.date);
        const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
        return `${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）${formatTime(s.startHour)}-${formatTime(s.endHour)}`;
    }).join('\n');
    const content = `${name}さんから有給申請がありました。\n\n【申請シフト】\n${shiftDates}`;
    state.messages.push({ id: Date.now().toString() + '_admin', to: '管理者', from: name, title, content, createdAt: new Date().toISOString(), read: false });
    saveToFirebase('messages', state.messages);
}

// 複数シフトの休日申請
function addHolidayRequestMultiple(name, selectedShifts, options) {
    const shiftsInfo = selectedShifts.map(s => ({
        date: s.date,
        startHour: options.customStartTime ? parseFloat(options.customStartTime) : s.startHour,
        endHour: options.customEndTime ? parseFloat(options.customEndTime) : s.endHour,
        originalStartHour: s.startHour,
        originalEndHour: s.endHour,
        overnight: s.overnight || false,
        isFixed: s.isFixed || false,
        fixedShiftId: s.fixedShiftId || null
    }));
    
    // 日付でソート
    shiftsInfo.sort((a, b) => a.date.localeCompare(b.date));
    
    // 開始日と終了日を取得
    const startDate = shiftsInfo[0].date;
    const endDate = shiftsInfo[shiftsInfo.length - 1].date;
    
    const r = {
        id: Date.now().toString(),
        status: 'pending',
        createdAt: new Date().toISOString(),
        name: name,
        startDate: startDate,
        endDate: endDate,
        selectedShifts: shiftsInfo,
        swapRequested: options.swapRequested,
        swapPartner: options.swapPartner,
        reason: options.reason,
        hasCustomTime: !!(options.customStartTime || options.customEndTime)
    };
    
    state.holidayRequests.push(r);
    saveToFirebase('holidayRequests', state.holidayRequests);
    trackUsage('request_holiday', name);
    
    // 管理者に通知
    const title = '🏠 休日申請';
    const shiftDates = shiftsInfo.map(s => {
        const d = new Date(s.date);
        const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
        return `${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）${formatTime(s.startHour)}-${formatTime(s.endHour)}`;
    }).join('\n');
    let content = `${name}さんから休日申請がありました。\n\n【申請シフト】\n${shiftDates}\n\n理由: ${options.reason}`;
    if (options.swapRequested && options.swapPartner) {
        content += `\nシフト交代: ${options.swapPartner}さんと交代`;
    }
    state.messages.push({ id: Date.now().toString() + '_admin', to: '管理者', from: name, title, content, createdAt: new Date().toISOString(), read: false });
    saveToFirebase('messages', state.messages);
}

// 有給申請用のシフトリストを更新
function updateLeaveShiftList() {
    const name = document.getElementById('leaveName').value;
    const container = document.getElementById('leaveShiftList');
    
    if (!name) {
        container.innerHTML = '<p class="no-shift-message">申請者を選択してください</p>';
        return;
    }
    
    const shifts = getEmployeeShiftsForPeriod(name, 4); // 4週間分
    
    if (shifts.length === 0) {
        container.innerHTML = '<p class="no-shift-message">該当するシフトがありません</p>';
        return;
    }
    
    container.innerHTML = shifts.map(s => {
        const d = new Date(s.date);
        const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
        const dayColor = d.getDay() === 0 ? '#ef4444' : (d.getDay() === 6 ? '#3b82f6' : 'var(--text-primary)');
        const badges = [];
        if (s.isFixed) badges.push('<span style="font-size: 0.75rem; padding: 2px 8px; border-radius: 10px; background: #f59e0b; color: white; flex-shrink: 0; margin-left: auto;">固定</span>');
        if (s.overnight) badges.push('<span style="font-size: 0.75rem; padding: 2px 8px; border-radius: 10px; background: #6366f1; color: white; flex-shrink: 0; margin-left: auto;">夜勤</span>');
        
        const shiftInfo = JSON.stringify(s).replace(/"/g, '&quot;');
        const dateText = `${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）`;
        const timeText = `${formatTime(s.startHour)} 〜 ${formatTime(s.endHour)}${s.overnight ? ' （翌日）' : ''}`;
        
        return `
            <div class="shift-selection-item" data-shift-info="${shiftInfo}" onclick="toggleShiftSelection(this)" style="display: flex; align-items: center; gap: 12px; padding: 12px; margin-bottom: 8px; background: var(--bg-secondary); border-radius: 6px; border: 1px solid var(--border-color); cursor: pointer; width: 100%; box-sizing: border-box;">
                <input type="checkbox" class="shift-selection-checkbox" style="width: 20px; height: 20px; min-width: 20px; max-width: 20px; flex-shrink: 0; padding: 0; margin: 0; cursor: pointer;">
                <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px;">
                    <span style="font-weight: 600; font-size: 0.95rem; color: ${dayColor}; display: block;">${dateText}</span>
                    <span style="font-size: 0.9rem; color: var(--text-secondary); display: block;">${timeText}</span>
                </div>
                ${badges.join('')}
            </div>
        `;
    }).join('');
}

// 休日申請用のシフトリストを更新
function updateHolidayShiftList() {
    const name = document.getElementById('holidayName').value;
    const container = document.getElementById('holidayShiftList');
    const timeRangeGroup = document.getElementById('holidayTimeRangeGroup');
    
    if (!name) {
        container.innerHTML = '<p class="no-shift-message">申請者を選択してください</p>';
        timeRangeGroup.style.display = 'none';
        return;
    }
    
    const shifts = getEmployeeShiftsForPeriod(name, 4); // 4週間分
    
    if (shifts.length === 0) {
        container.innerHTML = '<p class="no-shift-message">該当するシフトがありません</p>';
        timeRangeGroup.style.display = 'none';
        return;
    }
    
    container.innerHTML = shifts.map(s => {
        const d = new Date(s.date);
        const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
        const dayColor = d.getDay() === 0 ? '#ef4444' : (d.getDay() === 6 ? '#3b82f6' : 'var(--text-primary)');
        const badges = [];
        if (s.isFixed) badges.push('<span style="font-size: 0.75rem; padding: 2px 8px; border-radius: 10px; background: #f59e0b; color: white; flex-shrink: 0; margin-left: auto;">固定</span>');
        if (s.overnight) badges.push('<span style="font-size: 0.75rem; padding: 2px 8px; border-radius: 10px; background: #6366f1; color: white; flex-shrink: 0; margin-left: auto;">夜勤</span>');
        
        const shiftInfo = JSON.stringify(s).replace(/"/g, '&quot;');
        const dateText = `${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）`;
        const timeText = `${formatTime(s.startHour)} 〜 ${formatTime(s.endHour)}${s.overnight ? ' （翌日）' : ''}`;
        
        return `
            <div class="shift-selection-item" data-shift-info="${shiftInfo}" onclick="toggleShiftSelection(this, 'holiday')" style="display: flex; align-items: center; gap: 12px; padding: 12px; margin-bottom: 8px; background: var(--bg-secondary); border-radius: 6px; border: 1px solid var(--border-color); cursor: pointer; width: 100%; box-sizing: border-box;">
                <input type="checkbox" class="shift-selection-checkbox" style="width: 20px; height: 20px; min-width: 20px; max-width: 20px; flex-shrink: 0; padding: 0; margin: 0; cursor: pointer;">
                <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px;">
                    <span style="font-weight: 600; font-size: 0.95rem; color: ${dayColor}; display: block;">${dateText}</span>
                    <span style="font-size: 0.9rem; color: var(--text-secondary); display: block;">${timeText}</span>
                </div>
                ${badges.join('')}
            </div>
        `;
    }).join('');
    
    // 時間帯選択を表示
    timeRangeGroup.style.display = 'block';
    updateHolidayTimeOptions();
}

// シフト選択の切り替え
function toggleShiftSelection(element, type) {
    const checkbox = element.querySelector('.shift-selection-checkbox');
    checkbox.checked = !checkbox.checked;
    element.classList.toggle('selected', checkbox.checked);
    
    // 休日申請の場合、時間選択を更新
    if (type === 'holiday') {
        updateHolidayTimeOptions();
    }
}

// 休日申請の時間選択オプションを更新
function updateHolidayTimeOptions() {
    const startSelect = document.getElementById('holidayStartTime');
    const endSelect = document.getElementById('holidayEndTime');
    
    // 選択されたシフトを取得
    const selectedItems = document.querySelectorAll('#holidayShiftList .shift-selection-checkbox:checked');
    
    if (selectedItems.length === 0) {
        startSelect.innerHTML = '<option value="">シフト開始時刻</option>';
        endSelect.innerHTML = '<option value="">シフト終了時刻</option>';
        return;
    }
    
    // 最初に選択されたシフトを基準にする
    const firstItem = selectedItems[0].closest('.shift-selection-item');
    const shiftData = JSON.parse(firstItem.dataset.shiftInfo);
    
    // 開始時刻の選択肢を生成
    startSelect.innerHTML = '<option value="">シフト開始時刻</option>';
    for (let h = shiftData.startHour; h < shiftData.endHour; h += 0.25) {
        startSelect.innerHTML += `<option value="${h}">${formatTime(h)}</option>`;
    }
    
    // 終了時刻の選択肢を生成
    endSelect.innerHTML = '<option value="">シフト終了時刻</option>';
    for (let h = shiftData.startHour + 0.25; h <= shiftData.endHour; h += 0.25) {
        endSelect.innerHTML += `<option value="${h}">${formatTime(h)}</option>`;
    }
}

// 従業員のシフトを期間分取得
// ==========================================
// 自分のシフトカード
// ==========================================
function normalizeEmployeeName(name) {
    return String(name || '').replace(/[\s\u3000]+/g, '');
}

// ログイン中の本人に対応する従業員名を返す。users/{uid}/employeeName が最優先、次に登録名との一致
function getMyEmployeeName() {
    if (!currentUserData) return null;
    const saved = currentUserData.employeeName;
    if (saved && state.employees.some(e => e.name === saved)) return saved;
    const target = normalizeEmployeeName(currentUserData.displayName);
    if (!target) return null;
    const hit = state.employees.find(e => normalizeEmployeeName(e.name) === target);
    return hit ? hit.name : null;
}

// 本人が選んだ従業員名を保存（端末をまたいで効くよう Firebase に置く）
function setMyEmployeeName(name) {
    if (!currentUser || !currentUserData) return;
    currentUserData.employeeName = name || null;
    database.ref('users/' + currentUser.uid).update({ employeeName: name || null })
        .catch(err => console.error('従業員名の保存に失敗:', err));
    renderMyShiftCard();
    markMyShiftBars();
}

function formatShiftHour(val) {
    const h = Math.floor(val);
    const m = Math.round((val - h) * 60);
    return m ? `${h}:${String(m).padStart(2, '0')}` : `${h}:00`;
}

// 「次の出勤」の帯を光の線が1周する間隔（ミリ秒）。ここを変えれば頻度が変わる
const NEXT_SWEEP_MS = 6000;
// 直近の renderMyShiftCard() が求めた「次の出勤」（{date, startHour}）。無ければ null
let myNextShift = null;

// ガントチャート上の本人の「次の出勤」のバー1本に、光の線の目印（is-next）を付ける。
// バーは render() のたびに作り直されるので、ガントと自分のシフトカードの両方を描いた後に毎回呼ぶ
function markMyShiftBars() {
    const myName = currentUserData ? getMyEmployeeName() : null;
    document.querySelectorAll('#ganttBody .shift-bar').forEach(bar => {
        const d = bar._shiftData;
        const mine = !!(myName && d && d.name === myName && !d.isDayOff);
        const row = bar.closest('.gantt-row');
        // 夜勤の翌日継続分は除き、開始日のバー1本だけにする
        const isNext = mine && !!myNextShift && !d.isOvernightContinuation
            && !!row && row.dataset.date === myNextShift.date
            && Number(d.startHour) === Number(myNextShift.startHour);
        if (isNext && !bar.classList.contains('is-next')) {
            // 帯と同じく時計に合わせた位置から始め、上の帯と同時に走らせる。
            // 走っている最中に delay を書き換えると位置がずれるので、付ける瞬間だけ設定する
            bar.style.setProperty('--sweep-period', NEXT_SWEEP_MS + 'ms');
            bar.style.setProperty('--sweep-delay', -(performance.now() % NEXT_SWEEP_MS) + 'ms');
        }
        bar.classList.toggle('is-next', isNext);
    });
}

// ==========================================
// いと（「次の出勤」の帯に住むドット絵）
// ==========================================
// 絵は ito/ito-<名前>.png（sit は必須。ほかは無ければ sit で代用する）。
// 主がフリーピックで作った1枚絵から切り抜いたもの（176px四方・背景透明・足元を下端に揃えてある）。
// walk2 だけは walk1 の脚を寄せて作った合成（脚が交差する瞬間の形）。本物の2コマ目が来たら差し替える
// 住所の末尾に ?ito=work|soon|sleep|idle を付けると、確認用に状態を固定できる
const ITO_VER = '20261217g';
// 動きの周期（styles.css の ito* アニメーション）はすべてこの約数にしてある。
// カードを描き直しても動きが頭へ戻らないよう、時計に合わせた負の delay を渡すため
const ITO_SYNC_MS = 12000;
const ITO_MOODS = ['work', 'soon', 'sleep', 'idle'];
// 状態ごとの絵（1枚目, 2枚目）。2枚ある時の切り替え方は styles.css が状態ごとに決める:
//   soon = 歩きの2コマを交互に / idle = 立ち姿(walk1) からおすわり(sit) へ座り込む
const ITO_FRAMES = { work: ['sit'], idle: ['sit', 'walk1'], sleep: ['sleep'], soon: ['walk1', 'walk2'] };
const itoMissing = new Set(); // 読めなかった絵の名前。次からは最初から代用する
let itoPokeTimer = null, itoTalkTimer = null;

function itoSrc(name) { return `ito/ito-${name}.png?v=${ITO_VER}`; }

function itoForcedMood() {
    try {
        const m = new URLSearchParams(location.search).get('ito');
        return ITO_MOODS.includes(m) ? m : null;
    } catch (e) { return null; }
}

// 状態を決める。next は「終業がまだ来ていない最初のシフト」（{date, startHour}）か null。
// 優先順: 勤務中 > 出勤まで60分以内 > 夜（22〜5時）は眠る > のんびり
function itoMood(next, now = new Date()) {
    const forced = itoForcedMood();
    if (forced) return forced;
    if (next) {
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const days = Math.round((new Date(next.date + 'T00:00:00') - today) / 86400000);
        const hoursUntil = days * 24 + Number(next.startHour) - (now.getHours() + now.getMinutes() / 60);
        if (hoursUntil <= 0) return 'work';
        if (hoursUntil <= 1) return 'soon';
    }
    const h = now.getHours();
    return (h >= 22 || h < 5) ? 'sleep' : 'idle';
}

// タップした時のひと言
function itoSayText(mood, next) {
    if (mood === 'work') return 'おしごと がんばって！';
    if (mood === 'soon') return 'もうすぐ出勤だよ';
    if (mood === 'sleep') return 'むにゃ…';
    if (!next) return 'ゆっくり休んでね';
    const d = new Date(next.date + 'T00:00:00');
    return `次は ${d.getMonth() + 1}/${d.getDate()} だよ`;
}

function itoPetHtml(mood, say) {
    if (itoMissing.has('sit')) return ''; // 絵がまだ置かれていない → 何も出さない
    let frames = ITO_FRAMES[mood].filter(n => !itoMissing.has(n));
    if (!frames.length) frames = ['sit'];
    const imgs = frames.map((n, i) => `<img class="ito-f${i + 1}" data-ito="${n}" src="${itoSrc(n)}" alt="" draggable="false">`).join('');
    return `<button type="button" class="ito-pet${frames.length > 1 ? ' has-f2' : ''}" data-mood="${mood}" data-say="${say}" aria-label="いと" title="いと">
                <span class="ito-say" hidden></span>
                <span class="ito-walker"><span class="ito-body">${imgs}</span></span>
                ${mood === 'sleep' ? '<span class="ito-zzz" aria-hidden="true"><i>z</i><i>z</i><i>Z</i></span>' : ''}
            </button>`;
}

// root の中のいとに、動きの開始位置・絵が無い時の代用・タップを結び付ける
function itoWire(root) {
    const pet = root && root.querySelector('.ito-pet');
    if (!pet) return;
    pet.style.setProperty('--ito-delay', -(performance.now() % ITO_SYNC_MS) + 'ms');
    pet.querySelectorAll('img').forEach(img => {
        img.onerror = () => {
            itoMissing.add(img.dataset.ito);
            if (!pet.isConnected) return; // もう1枚の失敗で既に描き直した
            const parent = pet.parentElement;
            const tmp = document.createElement('div');
            tmp.innerHTML = itoPetHtml(pet.dataset.mood, pet.dataset.say);
            const fresh = tmp.firstElementChild;
            if (fresh) { pet.replaceWith(fresh); itoWire(parent); }
            else {
                // おすわりの絵すら無い → いとを消し、帯に空けておいた場所も戻す
                const band = parent && parent.querySelector('.my-shift-next');
                if (band) band.classList.remove('has-ito');
                pet.remove();
            }
        };
    });
    pet.onclick = () => itoPoke(pet);
}

// タップ: ひと跳ねして、ひと言を2.5秒出す。眠っている時はその間だけ起きる
function itoPoke(pet) {
    const say = pet.querySelector('.ito-say');
    const f1 = pet.querySelector('.ito-f1');
    const asleep = !!f1 && f1.dataset.ito === 'sleep';
    pet.classList.remove('is-poked');
    void pet.offsetWidth; // 連打しても跳ね直すよう、アニメーションを掛け直す
    pet.classList.add('is-poked', 'is-talking');
    if (say) { say.textContent = pet.dataset.say; say.hidden = false; }
    if (asleep) f1.src = itoSrc('sit');
    clearTimeout(itoPokeTimer);
    clearTimeout(itoTalkTimer);
    itoPokeTimer = setTimeout(() => pet.classList.remove('is-poked'), 500);
    itoTalkTimer = setTimeout(() => {
        pet.classList.remove('is-talking');
        if (say) say.hidden = true;
        if (asleep) f1.src = itoSrc('sleep');
    }, 2500);
}

// 毎分呼ぶ。状態が変わった時（出勤60分前になった・勤務が始まった／終わった・夜になった）だけカードを描き直す
function updateItoMood() {
    const card = document.getElementById('myShiftCard');
    const pet = card && card.querySelector('.ito-pet');
    if (!pet) return;
    const now = new Date();
    const todayStr = formatDate(now);
    const next = myNextShift;
    const ended = !!next && (next.date < todayStr
        || (next.date === todayStr && (next.overnight ? 24 : next.endHour) <= now.getHours() + now.getMinutes() / 60));
    if (ended || itoMood(next, now) !== pet.dataset.mood) {
        renderMyShiftCard();
        markMyShiftBars();
    }
}

function renderMyShiftCard() {
    const card = document.getElementById('myShiftCard');
    if (!card) return;
    if (!currentUserData) { card.style.display = 'none'; return; }

    // カードは render() のたびに中身を作り直すので、そのままだと光の線が毎回先頭へ戻る。
    // 時計に合わせた途中位置（負の delay）から始めさせ、描き直しても動きが途切れないようにする
    card.style.setProperty('--sweep-period', NEXT_SWEEP_MS + 'ms');
    card.style.setProperty('--sweep-delay', -(performance.now() % NEXT_SWEEP_MS) + 'ms');
    myNextShift = null; // 下で「次の出勤」が見つかったら入れ直す

    const esc = (v) => String(v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const myName = getMyEmployeeName();
    card.style.display = '';

    // 従業員名が決まらない → 一度だけ本人に選んでもらう
    if (!myName) {
        if (!state.employees.length) { card.style.display = 'none'; return; }
        const opts = state.employees.map(e => `<option value="${esc(e.name)}">${esc(e.name)}</option>`).join('');
        card.innerHTML = `
            <div class="my-shift-head">
                <div class="my-shift-title">👤 自分のシフト</div>
            </div>
            <div class="my-shift-pick">
                <span>あなたの名前を選ぶと、次の出勤と今週の予定がここに出ます。</span>
                <select id="myShiftPickSelect"><option value="">名前を選択</option>${opts}</select>
            </div>`;
        const sel = document.getElementById('myShiftPickSelect');
        if (sel) sel.onchange = () => { if (sel.value) setMyEmployeeName(sel.value); };
        return;
    }

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayStr = formatDate(todayStart);
    const upcoming = getEmployeeShiftsForPeriod(myName, 1, todayStart); // 今日から7日分
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];

    // 次の出勤: 休日上書きを除き、終業がまだ来ていない最初のシフト
    const nowHour = now.getHours() + now.getMinutes() / 60;
    const next = upcoming.find(s => {
        if (s.isDayOff) return false;
        if (s.date > todayStr) return true;
        const end = s.overnight ? 24 : s.endHour;
        return end > nowHour;
    });

    if (next) myNextShift = { date: next.date, startHour: next.startHour, endHour: next.endHour, overnight: !!next.overnight };

    // いと（帯の右端）。状態は時間帯と出勤までの時間で決まる
    const itoM = itoMood(next || null, now);
    const itoHtml = itoPetHtml(itoM, itoSayText(itoM, next || null));

    let nextHtml;
    if (!next) {
        nextHtml = `<div class="my-shift-next is-none${itoHtml ? ' has-ito' : ''}"><span class="my-shift-next-label">次の出勤</span><span>今後7日間の出勤予定はありません</span></div>`;
    } else {
        const d = new Date(next.date + 'T00:00:00');
        const dow = d.getDay();
        const dowCls = dow === 6 ? 'dow-sat' : (dow === 0 || getJapaneseHoliday(d)) ? 'dow-sun' : '';
        const diffDays = Math.round((d - todayStart) / 86400000);
        const isWorking = next.date === todayStr && next.startHour <= nowHour;
        let badge;
        if (isWorking) badge = '勤務中';
        else if (diffDays === 0) badge = '今日';
        else if (diffDays === 1) badge = '明日';
        else badge = `あと${diffDays}日`;
        const endLabel = next.overnight ? `翌${formatShiftHour(next.endHour)}` : formatShiftHour(next.endHour);
        nextHtml = `
            <div class="my-shift-next${isWorking ? ' is-working' : ''}${itoHtml ? ' has-ito' : ''}">
                <span class="my-shift-next-label">次の出勤</span>
                <span class="my-shift-next-date"><span class="${dowCls}">${d.getMonth() + 1}/${d.getDate()}（${dayNames[dow]}）</span></span>
                <span class="my-shift-next-time">${formatShiftHour(next.startHour)}〜${endLabel}</span>
                <span class="my-shift-next-badge">${badge}</span>
            </div>`;
    }

    // 今日から7日間のストリップ
    let weekHtml = '<div class="my-shift-week">';
    for (let i = 0; i < 7; i++) {
        const d = new Date(todayStart); d.setDate(d.getDate() + i);
        const ds = formatDate(d);
        const dow = d.getDay();
        const holiday = getJapaneseHoliday(d);
        const dayShifts = upcoming.filter(s => s.date === ds);
        const work = dayShifts.filter(s => !s.isDayOff);
        const dayOff = dayShifts.length > 0 && work.length === 0;
        const cls = ['my-shift-day'];
        if (ds === todayStr) cls.push('is-today');
        if (work.length) cls.push('has-shift');
        if (dayOff) cls.push('is-dayoff');
        if (dow === 6) cls.push('dow-sat');
        if (dow === 0 || holiday) cls.push('dow-sun');
        let timeHtml;
        if (work.length) {
            timeHtml = work.map(s => `${formatShiftHour(s.startHour)}<br>〜${s.overnight ? '<span class="overnight-mark">翌</span>' : ''}${formatShiftHour(s.endHour)}`).join('<br>');
        } else if (dayOff) {
            timeHtml = '休';
        } else {
            timeHtml = '－';
        }
        weekHtml += `<button type="button" class="${cls.join(' ')}" data-date="${ds}" title="${ds} の自分のシフトへ移動">
            <span class="my-shift-day-dow">${holiday ? '祝' : dayNames[dow]}</span>
            <span class="my-shift-day-date">${d.getDate()}</span>
            <span class="my-shift-day-time">${timeHtml}</span>
        </button>`;
    }
    weekHtml += '</div>';

    card.innerHTML = `
        <div class="my-shift-head">
            <div class="my-shift-title">👤 ${esc(myName)}さんのシフト <span class="my-shift-title-sub">今日から7日間</span></div>
            <button type="button" class="my-shift-change-link" id="myShiftChangeName">名前を変更</button>
        </div>
        <div class="my-shift-next-wrap">${nextHtml}${itoHtml}</div>
        ${weekHtml}`;

    // 日をタップ → その週に切り替え、その日の行と自分のバーへ移動して強調
    card.querySelectorAll('.my-shift-day').forEach(btn => {
        btn.onclick = () => {
            const ds = btn.dataset.date;
            state.currentWeekStart = getWeekStart(new Date(ds + 'T00:00:00'));
            render(); // 内部で scrollTop/Left を復元するので、その後に上書きする
            const gantt = document.querySelector('.gantt-container');
            if (gantt) gantt.scrollIntoView({ behavior: 'smooth', block: 'start' });
            focusGanttOnMyShift(ds, myName);
        };
    });
    const changeBtn = document.getElementById('myShiftChangeName');
    if (changeBtn) changeBtn.onclick = () => setMyEmployeeName(null);
    itoWire(card);
}

// ==========================================
// ヘッダーのドロップダウン（申請する / 印刷 / 表示サイズ）
// ==========================================
const headerMenus = [];

function setMenuOpen(menu, open) {
    const btn = menu.querySelector('.request-menu-btn');
    menu.classList.toggle('open', open);
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function closeAllHeaderMenus(except) {
    headerMenus.forEach(m => { if (m !== except) setMenuOpen(m, false); });
}

// menuId: .request-menu の要素。onItem: 項目(.request-menu-item)が押された後の処理（省略可）
function initDropdownMenu(menuId, onItem) {
    const menu = document.getElementById(menuId);
    if (!menu) return;
    const btn = menu.querySelector('.request-menu-btn');
    const panel = menu.querySelector('.request-menu-panel');
    if (!btn || !panel) return;
    headerMenus.push(menu);

    btn.onclick = (e) => {
        e.stopPropagation();
        const willOpen = !menu.classList.contains('open');
        closeAllHeaderMenus(menu);
        setMenuOpen(menu, willOpen);
    };

    // 項目を押したら閉じる。項目自身の onclick（既存処理）が先に動く
    panel.addEventListener('click', (e) => {
        const item = e.target.closest('.request-menu-item');
        if (!item) return;
        setMenuOpen(menu, false);
        if (onItem) onItem(item);
    });
}

function initHeaderMenus() {
    // 申請する: 開いたモーダルの申請者欄に本人を自動選択
    const applicantSelectByItem = {
        requestChangeBtn: 'changeApplicant',
        shiftSwapBtn: 'swapApplicant',
        requestLeaveBtn: 'leaveName',
        requestHolidayBtn: 'holidayName'
    };
    initDropdownMenu('requestMenu', (item) => {
        const selId = applicantSelectByItem[item.id];
        const myName = getMyEmployeeName();
        if (!selId || !myName) return;
        const sel = document.getElementById(selId);
        if (!sel || !Array.from(sel.options).some(o => o.value === myName)) return;
        sel.value = myName;
        sel.dispatchEvent(new Event('change'));
    });

    // 印刷（PDF出力 / 印刷）
    initDropdownMenu('printMenu');

    // 表示サイズ（週ナビ右端のスライダー入りポップオーバー。中を触っても閉じない）
    initDropdownMenu('zoomMenu');

    // 発注・スケジュール情報へ移動（シフト表の下にあるグループを開いてスクロール）
    const infoBtn = document.getElementById('infoJumpBtn');
    if (infoBtn) {
        infoBtn.onclick = () => {
            const group = document.getElementById('advisorGroup');
            const header = document.getElementById('advisorGroupHeader');
            const content = document.getElementById('advisorGroupContent');
            if (!group) return;
            if (header && content && content.classList.contains('collapsed')) header.click();
            // 展開で高さが変わった後にスクロールする
            setTimeout(() => group.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
        };
    }

    if (!headerMenus.length) return;
    document.addEventListener('click', (e) => {
        if (!headerMenus.some(m => m.contains(e.target))) closeAllHeaderMenus();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAllHeaderMenus();
    });
}

function getEmployeeShiftsForPeriod(employeeName, weeks, fromDate) {
    const shifts = [];
    const today = fromDate ? new Date(fromDate) : new Date();
    const endDate = new Date(today);
    endDate.setDate(endDate.getDate() + (weeks * 7));
    
    // 通常シフトを収集
    state.shifts.forEach(s => {
        if (s.name === employeeName && !s.hidden && !s.isLeaveOverride) {
            const shiftDate = new Date(s.date);
            if (shiftDate >= today && shiftDate <= endDate) {
                shifts.push({
                    date: s.date,
                    startHour: s.startHour,
                    endHour: s.endHour,
                    overnight: s.overnight || false,
                    isFixed: false,
                    shiftId: s.id
                });
            }
        }
    });
    
    // 固定シフトを収集（今日から指定週間分）
    const currentDate = new Date(today);
    while (currentDate <= endDate) {
        const dateStr = formatDate(currentDate);
        const dayOfWeek = currentDate.getDay();
        
        // この日に既に通常シフトがあるか確認
        const hasNormalShift = shifts.some(s => s.date === dateStr);
        
        if (!hasNormalShift) {
            // 臨時シフト日は固定シフトをスキップ
            const isSpecialDay = isSpecialEventDate(dateStr);
            if (isSpecialDay) { currentDate.setDate(currentDate.getDate() + 1); continue; }
            // 固定シフトを探す
            state.fixedShifts.forEach(f => {
                if (f.name === employeeName && f.dayOfWeek === dayOfWeek) {
                    // 有給や休日で上書きされていないか確認
                    const isOverridden = state.shifts.some(s => 
                        s.date === dateStr && 
                        s.fixedShiftOverride === f.id && 
                        (s.isLeaveOverride || s.hidden)
                    );
                    
                    if (!isOverridden) {
                        // 単日上書きがあるか確認
                        const override = state.shiftOverrides.find(o => o.fixedShiftId === f.id && o.date === dateStr);

                        // 「前日から開始」に変更した日は前日の通常シフトとして数えるので、ここでは積まない
                        if (isPrevDayMoveActive(override)) return;

                        // 休日上書きの場合は休日として追加
                        if (override && override.isDayOff) {
                            shifts.push({
                                date: dateStr,
                                startHour: f.startHour,
                                endHour: f.endHour,
                                overnight: f.overnight || false,
                                isFixed: true,
                                fixedShiftId: f.id,
                                isDayOff: true
                            });
                            return;
                        }

                        shifts.push({
                            date: dateStr,
                            startHour: override ? override.startHour : f.startHour,
                            endHour: override ? override.endHour : f.endHour,
                            overnight: override ? (override.overnight || false) : (f.overnight || false),
                            isFixed: true,
                            fixedShiftId: f.id
                        });
                    }
                }
            });
        }
        
        currentDate.setDate(currentDate.getDate() + 1);
    }
    
    // 日付でソート
    shifts.sort((a, b) => a.date.localeCompare(b.date));
    
    return shifts;
}

function addSwapRequest(d) {
    const r = { id: Date.now().toString(), status: 'pending', createdAt: new Date().toISOString(), ...d };
    state.swapRequests.push(r);
    saveToFirebase('swapRequests', state.swapRequests);
    trackUsage('request_swap', d.applicant);

    // シフト情報を取得（固定シフトの場合も対応）
    let shiftInfo = null;
    if (d.shiftId && d.shiftId.startsWith('fx-')) {
        // 固定シフトの場合: fx-{originalId}-{dateStr} 形式
        const parts = d.shiftId.split('-');
        const originalId = parts[1];
        const dateStr = parts.slice(2).join('-');
        const fixed = state.fixedShifts.find(f => f.id === originalId);
        if (fixed) {
            shiftInfo = { date: dateStr, startHour: fixed.startHour, endHour: fixed.endHour, name: fixed.name };
        }
    } else {
        const shift = state.shifts.find(s => s.id === d.shiftId);
        if (shift) {
            shiftInfo = { date: shift.date, startHour: shift.startHour, endHour: shift.endHour, name: shift.name };
        }
    }

    // 交代相手にメッセージを送信（管理者は管理者パネルで確認できるため通知しない）
    if (shiftInfo) {
        const title = '🤝 シフト交代依頼';
        const timeDisplay = `${formatTime(shiftInfo.startHour)}-${formatTime(shiftInfo.endHour)}`;
        const content = `${d.applicant}さんから${d.targetEmployee}さんへシフト交代依頼がありました。\nシフト: ${shiftInfo.date} ${timeDisplay}\n現在の担当: ${shiftInfo.name}\n交代先: ${d.targetEmployee}\nメッセージ: ${d.message}`;

        // 交代相手に通知
        state.messages.push({ id: Date.now().toString() + '_target', to: d.targetEmployee, from: d.applicant, title, content, createdAt: new Date().toISOString(), read: false });

        saveToFirebase('messages', state.messages);
    }
}
function addEmployee(d) { const e = { id: Date.now().toString(), ...d }; state.employees.push(e); saveToFirebase('employees', state.employees); }
function deleteEmployee(id) { state.employees = state.employees.filter(e => e.id !== id); saveToFirebase('employees', state.employees); }
function updateEmployee(id, d) {
    const i = state.employees.findIndex(e => e.id === id);
    if (i >= 0) {
        state.employees[i] = { ...state.employees[i], ...d };
        saveToFirebase('employees', state.employees);
    }
}

// ====== 臨時シフト（特別イベント）管理 ======
function addSpecialEvent(d) {
    const e = { id: Date.now().toString(), createdAt: new Date().toISOString(), ...d };
    state.specialEvents.push(e);
    saveToFirebase('specialEvents', state.specialEvents);
    trackUsage('add_special_event', d.name || '管理者');
}

function updateSpecialEvent(id, d) {
    const i = state.specialEvents.findIndex(e => e.id === id);
    if (i >= 0) {
        state.specialEvents[i] = { ...state.specialEvents[i], ...d };
        saveToFirebase('specialEvents', state.specialEvents);
    }
}

function deleteSpecialEvent(id) {
    state.specialEvents = state.specialEvents.filter(e => e.id !== id);
    saveToFirebase('specialEvents', state.specialEvents);
}

// 指定日がイベント日かチェック
function isSpecialEventDate(dateStr) {
    return state.specialEvents.some(e => e.date === dateStr);
}

// 指定日のイベント情報を取得
function getSpecialEvent(dateStr) {
    return state.specialEvents.find(e => e.date === dateStr);
}

// 臨時シフト管理画面をレンダリング
function renderSpecialEventManagement(container) {
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    
    // イベントを日付でソート
    const sortedEvents = [...state.specialEvents].sort((a, b) => a.date.localeCompare(b.date));
    const today = formatDate(new Date());
    const upcomingEvents = sortedEvents.filter(e => e.date >= today);
    const pastEvents = sortedEvents.filter(e => e.date < today);
    
    let html = `
        <div style="padding: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
                <h3 style="margin: 0; color: var(--text-primary);">⚡ 臨時シフト管理</h3>
                <button class="btn btn-primary btn-sm" onclick="openSpecialEventModal()">＋ イベント日を追加</button>
            </div>
            <p style="color: var(--text-secondary); font-size: 0.85rem; margin-bottom: 16px;">
                イベント日を登録すると、その日の固定シフトが自動停止され、臨時シフトのみが表示されます。<br>
                臨時シフトは通常の「シフト追加」から登録してください（自動的に臨時マークが付きます）。
            </p>
    `;
    
    // 今後のイベント
    html += `<h4 style="color: #f59e0b; margin-bottom: 8px;">📅 今後のイベント (${upcomingEvents.length}件)</h4>`;
    if (upcomingEvents.length === 0) {
        html += `<p style="color: var(--text-muted); padding: 12px; text-align: center;">予定されているイベントはありません</p>`;
    } else {
        upcomingEvents.forEach(e => {
            const d = new Date(e.date);
            const dayColor = d.getDay() === 0 ? '#ef4444' : (d.getDay() === 6 ? '#3b82f6' : 'var(--text-primary)');
            const dateDisplay = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）`;
            
            // この日のシフト数をカウント
            const dayShiftCount = state.shifts.filter(s => s.date === e.date && !s.hidden && !s.isLeaveOverride).length;
            
            html += `
                <div style="background: var(--bg-secondary); border: 1px solid #f59e0b40; border-radius: 8px; padding: 14px; margin-bottom: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                        <div style="flex: 1;">
                            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                                <span style="font-size: 1.2rem;">⚡</span>
                                <span style="font-weight: 700; font-size: 1rem; color: ${dayColor};">${dateDisplay}</span>
                            </div>
                            <div style="font-weight: 600; color: var(--text-primary); font-size: 0.95rem; margin-bottom: 4px;">${e.eventName || 'イベント'}</div>
                            ${e.description ? `<div style="color: var(--text-secondary); font-size: 0.85rem;">${e.description}</div>` : ''}
                            <div style="margin-top: 6px; display: flex; gap: 8px; align-items: center;">
                                <span style="font-size: 0.8rem; padding: 2px 8px; border-radius: 10px; background: ${e.suppressFixed !== false ? '#dc262640' : '#22c55e40'}; color: ${e.suppressFixed !== false ? '#f87171' : '#4ade80'};">
                                    固定シフト: ${e.suppressFixed !== false ? '停止' : '有効'}
                                </span>
                                <span style="font-size: 0.8rem; color: var(--text-muted);">臨時シフト: ${dayShiftCount}件</span>
                            </div>
                        </div>
                        <div style="display: flex; gap: 6px;">
                            <button class="btn btn-sm" style="background: var(--bg-tertiary); color: var(--text-secondary); border: 1px solid var(--border-color); padding: 4px 10px; font-size: 0.8rem;" onclick="openEditSpecialEventModal('${e.id}')">編集</button>
                            <button class="btn btn-sm" style="background: #7f1d1d40; color: #f87171; border: 1px solid #7f1d1d; padding: 4px 10px; font-size: 0.8rem;" onclick="if(confirm('このイベントを削除しますか？\\n※臨時シフトは削除されません')){deleteSpecialEvent('${e.id}')}">削除</button>
                        </div>
                    </div>
                </div>
            `;
        });
    }
    
    // 過去のイベント
    if (pastEvents.length > 0) {
        html += `<h4 style="color: var(--text-muted); margin-top: 16px; margin-bottom: 8px;">📋 過去のイベント (${pastEvents.length}件)</h4>`;
        pastEvents.slice(-5).reverse().forEach(e => {
            const d = new Date(e.date);
            const dateDisplay = `${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）`;
            html += `
                <div style="background: var(--bg-primary); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 14px; margin-bottom: 6px; opacity: 0.7;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <span style="color: var(--text-muted);">${dateDisplay}</span>
                            <span style="color: var(--text-secondary); margin-left: 8px;">${e.eventName || 'イベント'}</span>
                        </div>
                        <button class="btn btn-sm" style="background: transparent; color: var(--text-muted); border: 1px solid var(--border-color); padding: 2px 8px; font-size: 0.75rem;" onclick="if(confirm('削除しますか？')){deleteSpecialEvent('${e.id}')}">削除</button>
                    </div>
                </div>
            `;
        });
    }
    
    html += `</div>`;
    container.innerHTML = html;
}

// 臨時イベント追加モーダルを開く
function openSpecialEventModal() {
    document.getElementById('specialEventModalTitle').textContent = '⚡ イベント日を追加';
    document.getElementById('specialEventSubmitBtn').textContent = '追加';
    document.getElementById('editSpecialEventId').value = '';
    document.getElementById('specialEventDate').value = formatDate(new Date());
    document.getElementById('specialEventName').value = '';
    document.getElementById('specialEventDescription').value = '';
    document.getElementById('suppressFixedShifts').checked = true;
    openModal(document.getElementById('specialEventModalOverlay'));
}

// 臨時イベント編集モーダルを開く
function openEditSpecialEventModal(id) {
    const e = state.specialEvents.find(x => x.id === id);
    if (!e) return;
    document.getElementById('specialEventModalTitle').textContent = '⚡ イベント日を編集';
    document.getElementById('specialEventSubmitBtn').textContent = '更新';
    document.getElementById('editSpecialEventId').value = id;
    document.getElementById('specialEventDate').value = e.date;
    document.getElementById('specialEventName').value = e.eventName || '';
    document.getElementById('specialEventDescription').value = e.description || '';
    document.getElementById('suppressFixedShifts').checked = e.suppressFixed !== false;
    openModal(document.getElementById('specialEventModalOverlay'));
}

// 従業員編集モーダルを開く
function openEditEmployeeModal(id) {
    const emp = state.employees.find(e => e.id === id);
    if (!emp) return;

    // モーダルタイトルとボタンテキストを変更
    document.getElementById('employeeModalTitle').textContent = '👤 従業員編集';
    document.getElementById('employeeSubmitBtn').textContent = '更新';
    document.getElementById('editEmployeeId').value = id;

    // フォームに現在の値をセット
    document.getElementById('employeeName').value = emp.name || '';
    document.getElementById('employeeRole').value = emp.role || 'staff';
    document.getElementById('employeeShiftTime').value = emp.shiftTime || 'day';

    // 発注担当分類のチェックボックスをリセットして現在の値をセット
    document.querySelectorAll('input[name="orderCategory"]').forEach(cb => {
        cb.checked = emp.orderCategories && emp.orderCategories.includes(cb.value);
    });

    // モーダルを開く
    openModal(document.getElementById('employeeModalOverlay'));
}

// 従業員追加モーダルを開く（リセット用）
function openAddEmployeeModal() {
    // モーダルタイトルとボタンテキストをリセット
    document.getElementById('employeeModalTitle').textContent = '👤 従業員追加';
    document.getElementById('employeeSubmitBtn').textContent = '追加';
    document.getElementById('editEmployeeId').value = '';

    // フォームをリセット
    document.getElementById('employeeName').value = '';
    document.getElementById('employeeRole').value = 'staff';
    document.getElementById('employeeShiftTime').value = 'day';

    // 発注担当分類のチェックボックスをリセット
    document.querySelectorAll('input[name="orderCategory"]').forEach(cb => {
        cb.checked = false;
    });

    // モーダルを開く
    openModal(document.getElementById('employeeModalOverlay'));
}

function addHolidayRequest(d) {
    const r = { id: Date.now().toString(), status: 'pending', createdAt: new Date().toISOString(), ...d };
    state.holidayRequests.push(r);
    saveToFirebase('holidayRequests', state.holidayRequests);
    trackUsage('request_holiday', d.name);

    // 管理者に通知
    const title = '🏠 休日申請';
    let content = `${d.name}さんから休日申請がありました。\n期間: ${d.startDate} 〜 ${d.endDate}\n理由: ${d.reason}`;
    if (d.swapRequested && d.swapPartner) {
        content += `\nシフト交代: ${d.swapPartner}さんと交代`;
    }
    state.messages.push({ id: Date.now().toString() + '_admin', to: '管理者', from: d.name, title, content, createdAt: new Date().toISOString(), read: false });
    saveToFirebase('messages', state.messages);
}

// 半休を作成する関数
function createHalfDayOff(s, halfDayType) {
    // シフトの担当者名と日付を取得
    let name, date, startHour, endHour, overnight;

    if (s.isFixed) {
        const parts = s.id.split('-');
        const originalId = parts[1];
        const fixed = state.fixedShifts.find(f => f.id === originalId);
        if (fixed) {
            name = fixed.name;
            date = resolveShiftOriginDate(s);
            startHour = fixed.startHour;
            endHour = fixed.endHour;
            overnight = fixed.overnight || false;
        }
    } else if (s.isOvernightContinuation && s.id.startsWith('on-')) {
        const originalId = s.id.replace('on-', '');
        const original = state.shifts.find(x => x.id === originalId);
        if (original) {
            name = original.name;
            date = original.date;
            startHour = original.startHour;
            endHour = original.endHour;
            overnight = original.overnight || false;
        }
    } else {
        name = s.name;
        date = s.date;
        startHour = s.startHour;
        endHour = s.endHour;
        overnight = s.overnight || false;
    }

    if (!name || !date) {
        alert('シフト情報の取得に失敗しました。');
        return;
    }

    // 半休の時間を計算（12時を境界とする）
    let halfStartHour, halfEndHour;
    if (halfDayType === 'morning') {
        // 午前半休: シフト開始〜12:00 を休みにする
        halfStartHour = Math.min(startHour, 12);
        halfEndHour = 12;
    } else {
        // 午後半休: 12:00〜シフト終了 を休みにする
        halfStartHour = 12;
        halfEndHour = Math.max(endHour, 12);
        // 夜勤で翌日にまたがる場合
        if (overnight) {
            halfEndHour = 24;
        }
    }

    // 承認済みの半休リクエストを作成
    const holidayRequest = {
        id: Date.now().toString(),
        name: name,
        startDate: date,
        endDate: date,
        startHour: halfStartHour,
        endHour: halfEndHour,
        overnight: false,
        halfDayType: halfDayType,  // 'morning' or 'afternoon'
        reason: halfDayType === 'morning' ? '午前半休' : '午後半休',
        swapRequested: false,
        swapPartner: null,
        status: 'approved',
        createdAt: new Date().toISOString(),
        approvedAt: new Date().toISOString(),
        processedBy: '管理者（即時承認）'
    };
    state.holidayRequests.push(holidayRequest);
    saveToFirebase('holidayRequests', state.holidayRequests);
    trackUsage('create_halfday', name);

    // シフトは削除せず、半休バーを表示する（シフトは残したまま）
    // 必要に応じてシフトを削除する場合はここに追加

    const typeText = halfDayType === 'morning' ? '午前半休' : '午後半休';
    showToast(`${typeText}に変更しました。`);
    render();
}
function sendBroadcast(title, content) {
    trackUsage('send_broadcast', '管理者');
    state.employees.forEach(e => {
        state.messages.push({ id: Date.now().toString() + e.id, to: e.name, from: '管理者', title, content, createdAt: new Date().toISOString(), read: false });
    });
    saveToFirebase('messages', state.messages);
}

// ==========================================
// ログイン時お知らせ（announcements）
// 管理者が手で投稿し、各スタッフのログイン時に1回だけポップアップ表示する。
// 既読は users/{uid}/seenAnnouncements/{id} に保存（端末をまたいでも二度出ない）。
// ==========================================
const ANNOUNCEMENT_MAX_AGE_DAYS = 30;
const ANNOUNCEMENT_TEMPLATES = ['シフトを更新しました', 'インテリジェンス記事を更新しました', '新規商品調査レポートを更新しました'];
let pendingAnnouncementAck = { uid: null, ids: [] };

function escapeAnnouncement(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function announcementHtml(a) {
    const body = a.body ? `<div class="announcement-body">${escapeAnnouncement(a.body).replace(/\n/g, '<br>')}</div>` : '';
    return `<div class="announcement-item"><div class="announcement-title">${escapeAnnouncement(a.title)}</div><div class="announcement-meta">${formatDateTime(a.createdAt)}${a.createdBy ? ' ・ ' + escapeAnnouncement(a.createdBy) : ''}</div>${body}</div>`;
}

// ログイン直後: 未読 かつ 30日以内 のお知らせを新しい順に出す。0件なら何もしない。
function showLoginAnnouncements(uid, userData) {
    const seen = (userData && userData.seenAnnouncements) || {};
    const cutoff = Date.now() - ANNOUNCEMENT_MAX_AGE_DAYS * 86400000;
    database.ref('announcements').once('value').then(snap => {
        const all = snap.val() ? Object.values(snap.val()) : [];
        const unread = all
            .filter(a => a && a.id && !seen[a.id] && new Date(a.createdAt).getTime() >= cutoff)
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        if (unread.length === 0) return;
        pendingAnnouncementAck = { uid, ids: unread.map(a => a.id) };
        const list = document.getElementById('announcementViewList');
        if (list) list.innerHTML = unread.map(announcementHtml).join('');
        openModal(document.getElementById('announcementViewOverlay'));
    }).catch(err => console.error('お知らせの取得に失敗:', err));
}

// 「確認しました」: 表示した分をまとめて既読にする
function ackAnnouncements() {
    const { uid, ids } = pendingAnnouncementAck;
    closeModal(document.getElementById('announcementViewOverlay'));
    if (!uid || ids.length === 0) return;
    const payload = {};
    ids.forEach(id => { payload[id] = true; });
    database.ref('users/' + uid + '/seenAnnouncements').update(payload)
        .catch(err => console.error('お知らせの既読保存に失敗:', err));
    pendingAnnouncementAck = { uid: null, ids: [] };
}

// 管理者: 投稿モーダルを開く（定型文があれば件名に入れておく）
function openAnnouncementModal(title) {
    const t = document.getElementById('announcementTitle');
    const b = document.getElementById('announcementBody');
    if (t) t.value = title || '';
    if (b) b.value = '';
    openModal(document.getElementById('announcementModalOverlay'));
    if (t) setTimeout(() => t.focus(), 50);
}

function postAnnouncement(title, body) {
    if (!title) return;
    const id = Date.now().toString();
    const item = {
        id,
        title,
        body: body || '',
        createdAt: new Date().toISOString(),
        createdBy: (currentUserData && currentUserData.displayName) || '管理者'
    };
    trackUsage('post_announcement', '管理者');
    // saveToFirebase はノード全体を上書きするため、子ノードへ直接書く
    database.ref('announcements/' + id).set(item).then(() => {
        // 投稿者自身は既読扱い（自分で自分の投稿を見せられないように）
        if (currentUser) database.ref('users/' + currentUser.uid + '/seenAnnouncements/' + id).set(true);
    }).catch(err => {
        console.error('お知らせの投稿に失敗:', err);
        alert('お知らせの投稿に失敗しました');
    });
}

function deleteAnnouncement(id) {
    if (!confirm('このお知らせを削除しますか？')) return;
    database.ref('announcements/' + id).remove().catch(err => {
        console.error('お知らせの削除に失敗:', err);
        alert('お知らせの削除に失敗しました');
    });
}

// 管理者タブ「全員へ通知」内のお知らせセクション
function renderAnnouncementAdmin(container) {
    const wrap = document.createElement('div');
    wrap.className = 'announcement-admin';
    const templates = ANNOUNCEMENT_TEMPLATES.map(t =>
        `<button class="btn btn-secondary btn-sm" onclick="openAnnouncementModal('${escapeAnnouncement(t)}')">${escapeAnnouncement(t)}</button>`
    ).join('');
    const sorted = [...state.announcements].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const cutoff = Date.now() - ANNOUNCEMENT_MAX_AGE_DAYS * 86400000;
    const rows = sorted.length === 0
        ? '<p class="announcement-empty">投稿済みのお知らせはありません</p>'
        : sorted.map(a => {
            const expired = new Date(a.createdAt).getTime() < cutoff;
            return `<div class="announcement-admin-row${expired ? ' expired' : ''}" data-ann-id="${escapeAnnouncement(a.id)}">
                <div class="announcement-admin-main">
                    <div class="announcement-title">${escapeAnnouncement(a.title)}</div>
                    <div class="announcement-meta">${formatDateTime(a.createdAt)}${expired ? ' ・ 表示期間終了' : ''} ・ 既読 <span class="announcement-seen-count">…</span>人</div>
                    ${a.body ? `<div class="announcement-body">${escapeAnnouncement(a.body).replace(/\n/g, '<br>')}</div>` : ''}
                </div>
                <button class="btn btn-danger btn-sm" onclick="deleteAnnouncement('${escapeAnnouncement(a.id)}')">削除</button>
            </div>`;
        }).join('');
    wrap.innerHTML = `
        <h3 class="announcement-admin-title">📣 ログイン時お知らせ</h3>
        <p class="announcement-admin-desc">各スタッフがログインした時に1回だけポップアップで表示されます。定型文を選ぶか自由入力で投稿してください。</p>
        <div class="announcement-templates">${templates}<button class="btn btn-primary btn-sm" onclick="openAnnouncementModal('')">✏️ 自由入力</button></div>
        <div class="announcement-admin-list">${rows}</div>`;
    container.appendChild(wrap);

    // 既読人数は users/*/seenAnnouncements を数える（ユーザー数は少ないので一度の取得で足りる）
    if (sorted.length > 0) {
        database.ref('users').once('value').then(snap => {
            const users = snap.val() ? Object.values(snap.val()) : [];
            wrap.querySelectorAll('.announcement-admin-row').forEach(row => {
                const id = row.dataset.annId;
                const n = users.filter(u => u && u.seenAnnouncements && u.seenAnnouncements[id]).length;
                const el = row.querySelector('.announcement-seen-count');
                if (el) el.textContent = n;
            });
        }).catch(() => { /* 表示だけなので失敗は無視 */ });
    }
}

// 承認・却下
function approveRequest(type, id) {
    const processedAt = new Date().toISOString();
    const processedBy = '管理者'; // 現在は管理者のみが承認可能
    trackUsage('admin_approve', '管理者');

    if (type === 'change') {
        const r = state.changeRequests.find(x => x.id === id);
        if (r) {
            const ref = resolveShiftRef(r.originalShiftId);
            if (!ref) {
                // 対象が消えているのに「承認済み」にすると、反映されないまま申請だけ閉じてしまう
                alert('対象のシフトが見つからないため承認できません。\nシフトが削除されている場合は、申請を却下してください。');
                return;
            }
            // 夜勤フラグを持たない旧形式の申請は、元のシフトの値を引き継ぐ
            const newOvernight = r.newOvernight !== undefined ? !!r.newOvernight : ref.overnight;
            // 変更後の時間が同じ人の別の勤務と重なる時は確かめる（変更されるシフト自身は比べない）
            const refNext = spParseDate(ref.date);
            refNext.setDate(refNext.getDate() + 1);
            const selfIds = ref.isFixed
                ? [`fx-${ref.fixed.id}-${ref.date}`, `fxo-${ref.fixed.id}-${formatDate(refNext)}`]
                : [ref.shift.id, `on-${ref.shift.id}`];
            if (ref.isFixed && isPrevDayMoveActive(ref.override)) selfIds.push(ref.override.movedShiftId, `on-${ref.override.movedShiftId}`);
            const overlaps = findShiftOverlaps(ref.name, r.newDate, r.newStartHour, r.newEndHour, newOvernight, o => selfIds.includes(String(o.id)));
            if (overlaps.length && !confirm(`${ref.name}さんの次の勤務と時間が重なります。\n\n${overlaps.join('\n')}\n\nこのまま承認しますか？`)) return;
            r.status = 'approved';
            r.approvedAt = processedAt;
            r.processedBy = processedBy;
            if (ref.isFixed) {
                // 「前日から開始」にしてある日は、前日に置いた通常シフトを消してから反映する
                // （残すと上書きが隠れたままになり、前日のシフトも二重に残る）
                if (isPrevDayMoveActive(ref.override)) deleteShift(ref.override.movedShiftId);
                // 固定シフトは毎週の定義を変えず、その日だけを単日上書きで変更する
                const applyOverride = (data) => {
                    if (ref.override) updateShiftOverride(ref.override.id, data);
                    else addShiftOverride({ fixedShiftId: ref.fixed.id, date: ref.date, ...data });
                };
                if (r.newDate === ref.date) {
                    applyOverride({ startHour: r.newStartHour, endHour: r.newEndHour, overnight: newOvernight, isDayOff: false });
                } else {
                    // 別の日へ移す: 元の日は休みにし、移動先に通常シフトを作る
                    applyOverride({ startHour: ref.startHour, endHour: ref.endHour, overnight: ref.overnight, isDayOff: true });
                    addShift({ date: r.newDate, name: ref.name, startHour: r.newStartHour, endHour: r.newEndHour, color: ref.fixed.color, overnight: newOvernight });
                }
            } else {
                const s = ref.shift;
                // 変更前の情報を保存
                s.changeHistory = {
                    previousDate: s.date,
                    previousStartHour: s.startHour,
                    previousEndHour: s.endHour,
                    changedAt: processedAt,
                    reason: r.reason
                };
                // 新しい情報に更新
                s.date = r.newDate;
                s.startHour = r.newStartHour;
                s.endHour = r.newEndHour;
                s.overnight = newOvernight;
            }
            saveToFirebase('shifts', state.shifts);
            saveToFirebase('changeRequests', state.changeRequests);
        }
    } else if (type === 'leave') {
        const r = state.leaveRequests.find(x => x.id === id);
        if (r) {
            r.status = 'approved';
            r.approvedAt = processedAt;
            r.processedBy = processedBy;
            // 取り消し時の復元用バックアップ
            r.deletedShifts = [];
            r.addedOverrideShiftIds = [];

            console.log('有給承認処理:', { name: r.name, startDate: r.startDate, endDate: r.endDate, selectedShifts: r.selectedShifts });

            // 選択シフト形式かどうかで処理を分岐
            if (r.selectedShifts && r.selectedShifts.length > 0) {
                // 新形式：選択されたシフトのみを処理
                r.shiftTimes = {};

                r.selectedShifts.forEach(shiftInfo => {
                    const dateStr = shiftInfo.date;

                    // シフト時間情報を保存（ガントチャート表示用）
                    r.shiftTimes[dateStr] = {
                        startHour: shiftInfo.startHour,
                        endHour: shiftInfo.endHour,
                        overnight: shiftInfo.overnight || false
                    };

                    if (shiftInfo.isFixed && shiftInfo.fixedShiftId) {
                        // 固定シフトの場合：上書きシフトを追加
                        const existingOverride = state.shifts.find(s =>
                            s.date === dateStr &&
                            s.fixedShiftOverride === shiftInfo.fixedShiftId
                        );

                        if (!existingOverride) {
                            const fixed = state.fixedShifts.find(f => f.id === shiftInfo.fixedShiftId);
                            if (fixed) {
                                const overrideId = 'leave-override-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
                                state.shifts.push({
                                    id: overrideId,
                                    date: dateStr,
                                    name: r.name,
                                    startHour: fixed.startHour,
                                    endHour: fixed.endHour,
                                    color: fixed.color,
                                    fixedShiftOverride: shiftInfo.fixedShiftId,
                                    isLeaveOverride: true,
                                    hidden: true
                                });
                                r.addedOverrideShiftIds.push(overrideId);
                                console.log('固定シフト上書き追加:', dateStr);
                            }
                        }
                    } else {
                        // 通常シフトの場合：該当シフトを削除（取り消し用にバックアップ）
                        // 同日に複数シフトがある場合に他のシフトを巻き込まないよう、
                        // まず時刻の完全一致で探し、無ければ従来の日付・担当者一致で削除
                        const hasExactMatch = state.shifts.some(s =>
                            s.date === dateStr && s.name === r.name &&
                            s.startHour === shiftInfo.startHour && s.endHour === shiftInfo.endHour
                        );
                        state.shifts = state.shifts.filter(s => {
                            if (s.date !== dateStr || s.name !== r.name) return true;
                            if (hasExactMatch && (s.startHour !== shiftInfo.startHour || s.endHour !== shiftInfo.endHour)) return true;
                            console.log('削除対象シフト:', s);
                            r.deletedShifts.push({ ...s });
                            return false;
                        });
                    }
                });
            } else {
                // 従来形式：期間内の全シフトを処理
                const startDate = new Date(r.startDate);
                const endDate = new Date(r.endDate);

                // 各日のシフト時間情報を保存（ガントチャート表示用）
                r.shiftTimes = {};
                const currentDateForShift = new Date(startDate);
                while (currentDateForShift <= endDate) {
                    const dateStr = formatDate(currentDateForShift);
                    const dayOfWeek = currentDateForShift.getDay();

                    // その日の通常シフトを探す
                    const normalShift = state.shifts.find(s => s.date === dateStr && s.name === r.name);
                    if (normalShift) {
                        r.shiftTimes[dateStr] = {
                            startHour: normalShift.startHour,
                            endHour: normalShift.endHour,
                            overnight: normalShift.overnight || false
                        };
                    } else {
                        // 固定シフトを探す
                        const fixedShift = state.fixedShifts.find(f => f.name === r.name && f.dayOfWeek === dayOfWeek);
                        if (fixedShift) {
                            r.shiftTimes[dateStr] = {
                                startHour: fixedShift.startHour,
                                endHour: fixedShift.endHour,
                                overnight: fixedShift.overnight || false
                            };
                        }
                    }
                    currentDateForShift.setDate(currentDateForShift.getDate() + 1);
                }

                // 通常シフトから該当者・該当期間のシフトを削除（取り消し用にバックアップ）
                const beforeCount = state.shifts.length;
                state.shifts = state.shifts.filter(s => {
                    const shiftDate = new Date(s.date);
                    const isInRange = shiftDate >= startDate && shiftDate <= endDate;
                    const isSamePerson = s.name === r.name;
                    if (isInRange && isSamePerson) {
                        console.log('削除対象シフト:', s);
                        r.deletedShifts.push({ ...s });
                    }
                    return !(isInRange && isSamePerson);
                });
                console.log('通常シフト削除:', beforeCount, '->', state.shifts.length);

                // 固定シフトの場合：該当日に「削除」マークのシフトを追加して上書き
                const fixedShiftsToOverride = state.fixedShifts.filter(f => f.name === r.name);
                console.log('固定シフト対象:', fixedShiftsToOverride);

                if (fixedShiftsToOverride.length > 0) {
                    const currentDate = new Date(startDate);
                    while (currentDate <= endDate) {
                        const dateStr = formatDate(currentDate);
                        const dayOfWeek = currentDate.getDay();

                        fixedShiftsToOverride.forEach(fixed => {
                            if (fixed.dayOfWeek === dayOfWeek) {
                                const existingOverride = state.shifts.find(s =>
                                    s.date === dateStr &&
                                    s.fixedShiftOverride === fixed.id
                                );

                                if (!existingOverride) {
                                    const overrideId = 'leave-override-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
                                    state.shifts.push({
                                        id: overrideId,
                                        date: dateStr,
                                        name: r.name,
                                        startHour: fixed.startHour,
                                        endHour: fixed.endHour,
                                        color: fixed.color,
                                        fixedShiftOverride: fixed.id,
                                        isLeaveOverride: true,
                                        hidden: true
                                    });
                                    r.addedOverrideShiftIds.push(overrideId);
                                    console.log('固定シフト上書き追加:', dateStr, fixed.name);
                                }
                            }
                        });

                        currentDate.setDate(currentDate.getDate() + 1);
                    }
                }
            }

            saveToFirebase('shifts', state.shifts);
            saveToFirebase('leaveRequests', state.leaveRequests);
        }
    } else if (type === 'swap') {
        const r = state.swapRequests.find(x => x.id === id);
        if (r) {
            r.status = 'approved';
            r.approvedAt = processedAt;
            r.processedBy = processedBy;

            // シフト情報を取得して更新（固定シフトの場合も対応）
            let updated = false;

            if (r.shiftId && r.shiftId.startsWith('fx-')) {
                // 固定シフトの場合: fx-{originalId}-{dateStr} 形式
                // 新しい通常シフトを作成して担当者を変更
                const parts = r.shiftId.split('-');
                const originalId = parts[1];
                const dateStr = parts.slice(2).join('-');
                const fixed = state.fixedShifts.find(f => f.id === originalId);
                if (fixed) {
                    // 固定シフトを元に新しい通常シフトを作成
                    const newShift = {
                        id: Date.now().toString(),
                        date: dateStr,
                        name: r.targetEmployee,
                        startHour: fixed.startHour,
                        endHour: fixed.endHour,
                        color: fixed.color,
                        overnight: fixed.overnight || false,
                        swapHistory: {
                            previousName: fixed.name,
                            newName: r.targetEmployee,
                            swappedAt: processedAt,
                            message: r.message
                        }
                    };
                    state.shifts.push(newShift);
                    updated = true;
                }
            } else if (r.shiftId) {
                // 通常シフトの場合
                const s = state.shifts.find(x => x.id === r.shiftId);
                if (s) {
                    // 交代前の情報を保存
                    s.swapHistory = {
                        previousName: s.name,
                        newName: r.targetEmployee,
                        swappedAt: processedAt,
                        message: r.message
                    };
                    // 新しい担当者に更新
                    s.name = r.targetEmployee;
                    updated = true;
                }
            }
            saveToFirebase('shifts', state.shifts);
            saveToFirebase('swapRequests', state.swapRequests);

            if (updated) {
                showToast('シフト交代を承認しました。\n' + r.fromEmployee + ' → ' + r.targetEmployee + '\nシフト表が更新されました。');
            } else {
                alert('承認しましたが、シフト表の更新に失敗しました。\nshiftId: ' + (r.shiftId || '未設定'));
            }
        }
    } else if (type === 'holiday') {
        const r = state.holidayRequests.find(x => x.id === id);
        if (r) {
            r.status = 'approved';
            r.approvedAt = processedAt;
            r.processedBy = processedBy;
            
            // 選択シフト形式の場合、shiftTimes情報を作成
            if (r.selectedShifts && r.selectedShifts.length > 0) {
                r.shiftTimes = {};
                r.selectedShifts.forEach(shiftInfo => {
                    r.shiftTimes[shiftInfo.date] = {
                        startHour: shiftInfo.startHour,
                        endHour: shiftInfo.endHour,
                        overnight: shiftInfo.overnight || false
                    };
                });
            }
            
            saveToFirebase('holidayRequests', state.holidayRequests);
            showToast('休日申請を承認しました。');
        }
    }
    // 再描画は saveToFirebase のリスナー経由（rAF集約）で行われる
}
// 承認済み有給の取り消し（管理者のみ）
// 休日を取り消し、休みボタンで削除されていたシフトを復元する
function cancelHolidayRequest(id) {
    const h = state.holidayRequests.find(x => x.id === id);
    if (!h) return;

    // 休みボタンで削除された通常シフトを復元
    if (Array.isArray(h.deletedShifts) && h.deletedShifts.length > 0) {
        h.deletedShifts.forEach(ds => {
            if (!state.shifts.some(s => s.id === ds.id)) {
                state.shifts.push({ ...ds });
            }
        });
        saveToFirebase('shifts', state.shifts);
    }

    state.holidayRequests = state.holidayRequests.filter(x => x.id !== id);
    saveToFirebase('holidayRequests', state.holidayRequests);
}

// 有給申請の対象日を表示用に整形する
// 複数シフト選択式は選択日が飛び飛びのことがあるため、期間（startDate〜endDate）ではなく実際の対象日を列挙する
function formatLeaveDates(r) {
    let dates = [];
    if (r.shiftTimes && Object.keys(r.shiftTimes).length > 0) {
        dates = Object.keys(r.shiftTimes);
    } else if (r.selectedShifts && r.selectedShifts.length > 0) {
        dates = r.selectedShifts.map(s => s.date);
    }
    dates = [...new Set(dates)].sort();
    if (dates.length === 0) {
        // 旧データ（期間ベース）
        return r.startDate !== r.endDate ? `${r.startDate}〜${r.endDate}` : r.startDate;
    }
    return dates.join('、');
}

function cancelLeaveRequest(id) {
    if (!state.isAdmin) {
        alert('有給の取り消しは管理者のみ可能です。');
        return;
    }
    const r = state.leaveRequests.find(x => x.id === id);
    if (!r || r.status !== 'approved') {
        alert('対象の有給申請が見つからないか、承認済みではありません。');
        return;
    }
    trackUsage('admin_cancel_leave', '管理者');

    // 1. 承認時に追加した有給上書きシフトを削除
    if (Array.isArray(r.addedOverrideShiftIds) && r.addedOverrideShiftIds.length > 0) {
        const removeIds = new Set(r.addedOverrideShiftIds);
        state.shifts = state.shifts.filter(s => !removeIds.has(s.id));
    } else {
        // 旧データ用フォールバック：name と期間で leave-override を掃除
        state.shifts = state.shifts.filter(s => {
            if (!s.isLeaveOverride || s.name !== r.name) return true;
            return !(s.date >= r.startDate && s.date <= r.endDate);
        });
    }

    let restoredCount = 0;
    let bestEffortCount = 0;

    // 2. 承認時に削除した通常シフトを復元（新データ：完全復元）
    if (Array.isArray(r.deletedShifts) && r.deletedShifts.length > 0) {
        r.deletedShifts.forEach(s => {
            if (!state.shifts.some(x => x.id === s.id)) {
                state.shifts.push({ ...s });
                restoredCount++;
            }
        });
    } else if (r.shiftTimes && Object.keys(r.shiftTimes).length > 0) {
        // 旧データ用ベストエフォート復元：shiftTimes から通常シフトのみ再構築
        // 固定シフトは override 削除で自然に復活するため再構築不要
        const personColor = [...state.shifts, ...state.fixedShifts]
            .find(s => s.name === r.name && s.color)?.color || null;

        Object.entries(r.shiftTimes).forEach(([dateStr, t]) => {
            const dayOfWeek = new Date(dateStr).getDay();

            // その曜日に固定シフトが存在し、かつ時刻が一致 → 固定シフト由来と判定（再構築不要）
            const matchingFixed = state.fixedShifts.find(f =>
                f.name === r.name &&
                f.dayOfWeek === dayOfWeek &&
                f.startHour === t.startHour &&
                f.endHour === t.endHour
            );
            if (matchingFixed) return;

            // 既に同じ日・人・時刻のシフトがあるならスキップ（重複防止）
            const exists = state.shifts.some(s =>
                s.date === dateStr &&
                s.name === r.name &&
                s.startHour === t.startHour &&
                s.endHour === t.endHour &&
                !s.isLeaveOverride
            );
            if (exists) return;

            // 通常シフトとして再構築
            const newShift = {
                id: 'leave-cancel-restore-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9),
                date: dateStr,
                name: r.name,
                startHour: t.startHour,
                endHour: t.endHour,
                overnight: !!t.overnight,
                restoredFromLeaveCancel: true
            };
            if (personColor) newShift.color = personColor;
            state.shifts.push(newShift);
            bestEffortCount++;
        });
    }

    // 3. 有給申請レコードを削除
    state.leaveRequests = state.leaveRequests.filter(x => x.id !== id);

    saveToFirebase('shifts', state.shifts);
    saveToFirebase('leaveRequests', state.leaveRequests);

    if (bestEffortCount > 0) {
        alert(`有給を取り消しました。\n旧データのため ${bestEffortCount} 件の通常シフトをベストエフォートで復元しました（色やメモなど一部情報は失われている場合があります）。`);
    }
}

function rejectRequest(type, id) {
    const processedAt = new Date().toISOString();
    const processedBy = '管理者';
    trackUsage('admin_reject', '管理者');

    let arr, refName;
    if (type === 'change') {
        arr = state.changeRequests;
        refName = 'changeRequests';
    } else if (type === 'leave') {
        arr = state.leaveRequests;
        refName = 'leaveRequests';
    } else if (type === 'holiday') {
        arr = state.holidayRequests;
        refName = 'holidayRequests';
    } else {
        arr = state.swapRequests;
        refName = 'swapRequests';
    }
    const r = arr.find(x => x.id === id);
    if (r) {
        r.status = 'rejected';
        r.rejectedAt = processedAt;
        r.processedBy = processedBy;
        saveToFirebase(refName, arr);
    }
    renderAdminPanel(); updateMessageBar();
}

// ナビ
// 週を切り替えた後の描画。天気がキャッシュ済みなら差し替えてから1回だけ描画し、
// 未取得なら先に描画してから取得する（取得後に fetchWeatherData が描き直す）
function renderAfterWeekChange() {
    const cached = weatherCache[formatDate(state.currentWeekStart)];
    if (cached) {
        state.weatherData = cached;
        render();
        renderOrderAdvisorExtended();
    } else {
        render();
        fetchWeatherData();
    }
}
function goToPrevWeek() { state.currentWeekStart.setDate(state.currentWeekStart.getDate() - 7); renderAfterWeekChange(); }
function goToNextWeek() { state.currentWeekStart.setDate(state.currentWeekStart.getDate() + 7); renderAfterWeekChange(); }
function goToThisWeek() { state.currentWeekStart = getWeekStart(new Date()); renderAfterWeekChange(); scrollGanttToNow(); }

// 認証
function showPinModal() { document.getElementById('adminPin').value = ''; document.getElementById('pinError').style.display = 'none'; openModal(document.getElementById('pinModalOverlay')); }
function verifyPin(p) { return p === CONFIG.ADMIN_PIN; }
function switchToAdmin() { state.isAdmin = true; document.getElementById('roleToggle').classList.add('admin'); document.getElementById('roleText').textContent = '管理者'; document.querySelector('.role-icon').textContent = '👑'; document.getElementById('adminPanel').style.display = 'block'; renderAdminPanel(); updateMessageBar(); laborRefreshGantt(); }
function switchToStaff() { state.isAdmin = false; document.getElementById('roleToggle').classList.remove('admin'); document.getElementById('roleText').textContent = 'スタッフ'; document.querySelector('.role-icon').textContent = '👤'; document.getElementById('adminPanel').style.display = 'none'; updateMessageBar(); shiftDraftLeave(); laborRefreshGantt(); }
function toggleRole() { state.isAdmin ? switchToStaff() : showPinModal(); }

// 管理者タブの通知バッジ更新
// ユーザー承認
function approveUser(uid) {
    if (!confirm('このユーザーを承認しますか？')) return;
    database.ref('users/' + uid).update({ status: 'approved' }).then(() => {
        showToast('ユーザーを承認しました');
        invalidatePendingUserCount();
        renderAdminPanel();
    }).catch(err => {
        console.error('承認エラー:', err);
        alert('承認に失敗しました');
    });
}

// ユーザー却下
function rejectUser(uid) {
    if (!confirm('このユーザーの登録を却下しますか？')) return;
    database.ref('users/' + uid).update({ status: 'rejected' }).then(() => {
        showToast('ユーザーを却下しました');
        invalidatePendingUserCount();
        renderAdminPanel();
    }).catch(err => {
        console.error('却下エラー:', err);
        alert('却下に失敗しました');
    });
}

// 承認待ちユーザー数のキャッシュ（renderAdminPanel のたびに同じクエリが飛ぶのを防ぐ）
let pendingUserCountCache = null;
function invalidatePendingUserCount() { pendingUserCountCache = null; }
function fetchPendingUserCount() {
    if (pendingUserCountCache !== null) return Promise.resolve(pendingUserCountCache);
    return database.ref('users').orderByChild('status').equalTo('pending').once('value')
        .then(snapshot => {
            pendingUserCountCache = snapshot.numChildren();
            return pendingUserCountCache;
        });
}

function updateAdminBadges() {
    const changeCount = state.changeRequests.filter(r => r.status === 'pending').length;
    const swapCount = state.swapRequests.filter(r => r.status === 'pending').length;
    const leaveCount = state.leaveRequests.filter(r => r.status === 'pending').length;
    const holidayCount = state.holidayRequests.filter(r => r.status === 'pending').length;

    // PWAアイコンバッジ（店長のiPhone用）: プッシュ通知の対象＝有給+休日のpending件数と揃える
    if ('setAppBadge' in navigator) {
        const appBadgeTotal = leaveCount + holidayCount;
        if (appBadgeTotal > 0) {
            navigator.setAppBadge(appBadgeTotal).catch(() => {});
        } else {
            navigator.clearAppBadge().catch(() => {});
        }
    }

    // 同期的にバッジを更新（state から取得できるもの）
    const badgeCounts = {
        shiftChanges: changeCount,
        shiftSwaps: swapCount,
        leaveRequests: leaveCount,
        holidayRequests: holidayCount
    };

    document.querySelectorAll('.admin-tab').forEach(tab => {
        const tabName = tab.dataset.tab;
        // userApproval は非同期で別途更新するのでここではスキップ
        if (tabName === 'userApproval') return;

        const existingBadge = tab.querySelector('.tab-badge');
        if (existingBadge) existingBadge.remove();

        const count = badgeCounts[tabName] || 0;
        if (count > 0) {
            const badge = document.createElement('span');
            badge.className = 'tab-badge';
            badge.textContent = count;
            tab.appendChild(badge);
        }
    });

    // トリガーボタンの合計バッジ（承認待ちユーザー分は除いた小計を一旦反映）
    updateAdminMenuTriggerBadge(changeCount + swapCount + leaveCount + holidayCount);

    // 承認待ちユーザー数を取得してバッジ更新（キャッシュ済みなら即時）
    fetchPendingUserCount()
        .then((userApprovalCount) => {
            const tab = document.querySelector('.admin-tab[data-tab="userApproval"]');
            if (!tab) return;

            const existingBadge = tab.querySelector('.tab-badge');
            if (existingBadge) existingBadge.remove();

            if (userApprovalCount > 0) {
                const badge = document.createElement('span');
                badge.className = 'tab-badge';
                badge.textContent = userApprovalCount;
                tab.appendChild(badge);
            }

            // トリガーボタンの合計バッジを最終確定
            updateAdminMenuTriggerBadge(changeCount + swapCount + leaveCount + holidayCount + userApprovalCount);
        })
        .catch((error) => {
            console.error('承認待ちユーザー数取得エラー:', error);
        });
}

// 管理者メニュー ポップアップの開閉
function openAdminMenuModal() {
    const overlay = document.getElementById('adminMenuModalOverlay');
    const trigger = document.getElementById('adminMenuTrigger');
    if (!overlay) return;
    overlay.classList.add('active');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
}

function closeAdminMenuModal() {
    const overlay = document.getElementById('adminMenuModalOverlay');
    const trigger = document.getElementById('adminMenuTrigger');
    if (!overlay) return;
    overlay.classList.remove('active');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
}

// トリガーボタンに「現在表示中のタブ名」を表示
function updateAdminMenuTriggerLabel() {
    const currentEl = document.getElementById('adminMenuCurrent');
    if (!currentEl) return;
    const activeTab = document.querySelector('.admin-tab[data-tab="' + state.activeAdminTab + '"]');
    if (!activeTab) return;
    // バッジ要素のテキストは除いてラベルを抽出
    const clone = activeTab.cloneNode(true);
    clone.querySelectorAll('.tab-badge').forEach(b => b.remove());
    currentEl.textContent = clone.textContent.trim();
}

// トリガーボタンの合計バッジを更新
function updateAdminMenuTriggerBadge(total) {
    const badge = document.getElementById('adminMenuTriggerBadge');
    if (!badge) return;
    if (total > 0) {
        badge.textContent = total;
        badge.style.display = '';
    } else {
        badge.style.display = 'none';
    }
}

// 固定シフト管理画面をレンダリング
function renderFixedShiftManagement(container) {
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    
    // 固定シフトを曜日でグループ化
    const groupedByDay = {};
    for (let i = 0; i < 7; i++) {
        groupedByDay[i] = state.fixedShifts.filter(f => f.dayOfWeek === i);
    }
    
    // 有効/無効を判定する関数
    const isActive = (f) => {
        const today = formatDate(new Date());
        if (f.startDate && today < f.startDate) return false;
        if (f.endDate && today > f.endDate) return false;
        return true;
    };
    
    // 統計情報
    const totalFixed = state.fixedShifts.length;
    const activeFixed = state.fixedShifts.filter(isActive).length;
    const expiredFixed = state.fixedShifts.filter(f => f.endDate && formatDate(new Date()) > f.endDate).length;
    
    let html = `
        <div class="fixed-shift-management">
            <div class="fixed-shift-summary">
                <div class="summary-item">
                    <span class="summary-label">総固定シフト数</span>
                    <span class="summary-value">${totalFixed}</span>
                </div>
                <div class="summary-item">
                    <span class="summary-label">有効</span>
                    <span class="summary-value active">${activeFixed}</span>
                </div>
                <div class="summary-item">
                    <span class="summary-label">期限切れ</span>
                    <span class="summary-value expired">${expiredFixed}</span>
                </div>
            </div>
            
            <div class="fixed-shift-list">
    `;
    
    // 月曜日から始めて曜日ごとに表示
    const dayOrder = [1, 2, 3, 4, 5, 6, 0]; // 月火水木金土日
    
    dayOrder.forEach(dayIndex => {
        const shifts = groupedByDay[dayIndex];
        const dayName = dayNames[dayIndex];
        const dayClass = dayIndex === 0 ? 'sunday' : dayIndex === 6 ? 'saturday' : '';
        
        html += `
            <div class="fixed-shift-day-group">
                <h4 class="day-header ${dayClass}">${dayName}曜日 (${shifts.length}件)</h4>
        `;
        
        if (shifts.length === 0) {
            html += `<p class="no-shifts">固定シフトなし</p>`;
        } else {
            shifts.forEach(f => {
                const active = isActive(f);
                const statusClass = active ? 'active' : 'inactive';
                const statusText = active ? '有効' : (f.endDate && formatDate(new Date()) > f.endDate ? '期限切れ' : '開始前');
                
                const startDateStr = f.startDate ? f.startDate : '指定なし';
                const endDateStr = f.endDate ? f.endDate : '無期限';
                
                html += `
                    <div class="fixed-shift-card ${statusClass}">
                        <div class="fixed-shift-color" style="background-color: ${f.color || '#6366f1'}"></div>
                        <div class="fixed-shift-info">
                            <div class="fixed-shift-name">${f.name}</div>
                            <div class="fixed-shift-time">
                                ${formatTime(f.startHour)} - ${formatTime(f.endHour)}
                                ${f.overnight ? '<span class="overnight-badge">🌙夜勤</span>' : ''}
                            </div>
                            <div class="fixed-shift-period">
                                <span class="period-label">有効期間:</span>
                                <span class="period-value">${startDateStr} ～ ${endDateStr}</span>
                            </div>
                        </div>
                        <div class="fixed-shift-status ${statusClass}">${statusText}</div>
                        <div class="fixed-shift-actions">
                            <button class="btn btn-secondary btn-sm" onclick="openEditFixedShiftModal('${f.id}')">✏️ 編集</button>
                            <button class="btn btn-danger btn-sm" onclick="confirmDeleteFixedShift('${f.id}')">🗑️ 削除</button>
                        </div>
                    </div>
                `;
            });
        }
        
        html += `</div>`;
    });
    
    html += `
            </div>
        </div>
    `;
    
    container.innerHTML = html;
}

// 固定シフト編集モーダルを開く
function openEditFixedShiftModal(id) {
    const f = state.fixedShifts.find(s => s.id === id);
    if (!f) return;
    
    // 曜日から日付を逆算（今週の該当曜日）
    const today = new Date();
    const currentDow = today.getDay();
    const diff = f.dayOfWeek - currentDow;
    const targetDate = new Date(today);
    targetDate.setDate(today.getDate() + diff);
    
    document.getElementById('shiftModalTitle').textContent = '固定シフト編集';
    document.getElementById('shiftSubmitBtn').textContent = '更新';
    document.getElementById('editShiftId').value = id;
    document.getElementById('shiftDate').value = formatDate(targetDate);
    updateShiftDateDay();
    document.getElementById('shiftName').value = f.name;
    document.getElementById('shiftStart').value = f.startHour;
    document.getElementById('shiftEnd').value = f.endHour;
    document.getElementById('overnightShift').checked = f.overnight || false;
    document.getElementById('fixedShift').checked = true;
    document.getElementById('fixedShift').disabled = true; // 固定シフト編集時はチェックを外せないように
    
    // 有効期間を設定
    document.getElementById('fixedShiftPeriod').style.display = 'block';
    document.getElementById('fixedStartDate').value = f.startDate || '';
    document.getElementById('fixedEndDate').value = f.endDate || '';
    document.getElementById('fixedNoEndDate').checked = !f.endDate;
    document.getElementById('fixedEndDate').disabled = !f.endDate;
    
    // 色を設定
    state.selectedColor = f.color || '#6366f1';
    document.querySelectorAll('.color-option').forEach(o => {
        o.classList.toggle('selected', o.dataset.color === state.selectedColor);
    });
    
    openModal(document.getElementById('modalOverlay'));
}

// 固定シフト削除確認
function confirmDeleteFixedShift(id) {
    const f = state.fixedShifts.find(s => s.id === id);
    if (!f) return;
    
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    if (confirm(`${f.name}さんの${dayNames[f.dayOfWeek]}曜日の固定シフトを削除しますか？\n\n※この操作は取り消せません。`)) {
        deleteFixedShift(id);
        renderAdminPanel();
    }
}

// 管理者パネル
function renderAdminPanel() {
    updateAdminBadges();
    const c = document.getElementById('adminContent');
    c.innerHTML = '';
    
    // トレンドレポートタブの場合はmax-heightを解除
    if (state.activeAdminTab === 'trendReports' || state.activeAdminTab === 'newProductReport' || state.activeAdminTab === 'productResearch' || state.activeAdminTab === 'laborCost') {
        c.classList.add('trend-reports-content');
    } else {
        c.classList.remove('trend-reports-content');
    }
    
    if (state.activeAdminTab === 'userApproval') {
        c.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">読み込み中...</p>';
        // 承認待ちと登録済み（最終ログイン一覧）を一度に取得する
        database.ref('users').once('value')
            .then((snapshot) => {
                c.innerHTML = '';
                const pendingUsers = [];
                const approvedUsers = [];
                snapshot.forEach(child => {
                    const u = { uid: child.key, ...child.val() };
                    const st = u.status || 'approved'; // 既存ユーザーはapproved扱い
                    if (st === 'pending') pendingUsers.push(u);
                    else if (st === 'approved') approvedUsers.push(u);
                });
                // 最新の件数が取れたのでバッジ用キャッシュも更新しておく
                pendingUserCountCache = pendingUsers.length;
                if (!pendingUsers.length) {
                    c.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">承認待ちユーザーなし</p>';
                }
                pendingUsers.forEach(u => {
                    const card = document.createElement('div');
                    card.className = 'request-card';
                    const createdAt = u.createdAt ? new Date(u.createdAt).toLocaleString('ja-JP') : '不明';
                    card.innerHTML = `<div class="request-info"><h4>👤 ユーザー登録申請</h4><p>名前: ${u.displayName || '不明'}</p><p>従業員番号: ${u.staffId || '不明'}</p><p>登録日時: ${createdAt}</p></div><div class="request-actions"><button class="btn btn-success btn-sm" onclick="approveUser('${u.uid}')">承認</button><button class="btn btn-danger btn-sm" onclick="rejectUser('${u.uid}')">却下</button></div>`;
                    c.appendChild(card);
                });
                c.appendChild(renderUserLoginList(approvedUsers));
            })
            .catch((error) => {
                console.error('ユーザー承認データ取得エラー:', error);
                c.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">データの取得に失敗しました。<br><small>Firebaseのセキュリティルールを確認してください。</small></p>';
            });
    } else if (state.activeAdminTab === 'shiftChanges') {
        const reqs = state.changeRequests.filter(r => r.status === 'pending');
        if (!reqs.length) { c.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">承認待ちなし</p>'; return; }
        reqs.forEach(r => {
            const s = resolveShiftRef(r.originalShiftId);
            const targetText = s ? `${s.name} - ${s.date} ${formatTime(s.startHour)}-${formatTime(s.endHour)}${s.isFixed ? ' [固定]' : ''}` : '不明（シフトが見つかりません）';
            const card = document.createElement('div'); card.className = 'request-card';
            card.innerHTML = `<div class="request-info"><h4>🔄 シフト変更申請</h4><p>申請者: ${r.applicant || '不明'}</p><p>対象シフト: ${targetText}</p><p>変更後: ${r.newDate} ${formatTime(r.newStartHour)}-${formatTime(r.newEndHour)}${r.newOvernight ? '（夜勤・翌日まで）' : ''}</p><p>理由: ${r.reason}</p></div><div class="request-actions"><button class="btn btn-success btn-sm" onclick="approveRequest('change','${r.id}')">承認</button><button class="btn btn-danger btn-sm" onclick="rejectRequest('change','${r.id}')">却下</button></div>`;
            c.appendChild(card);
        });
    } else if (state.activeAdminTab === 'shiftSwaps') {
        const reqs = state.swapRequests.filter(r => r.status === 'pending');
        if (!reqs.length) { c.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">承認待ちなし</p>'; return; }
        reqs.forEach(r => {
            // シフト情報を取得（固定シフトの場合も対応）
            let shiftInfo = null;
            if (r.shiftId && r.shiftId.startsWith('fx-')) {
                const parts = r.shiftId.split('-');
                const originalId = parts[1];
                const dateStr = parts.slice(2).join('-');
                const fixed = state.fixedShifts.find(f => f.id === originalId);
                if (fixed) {
                    shiftInfo = { date: dateStr, startHour: fixed.startHour, endHour: fixed.endHour };
                }
            } else {
                const s = state.shifts.find(x => x.id === r.shiftId);
                if (s) {
                    shiftInfo = { date: s.date, startHour: s.startHour, endHour: s.endHour };
                }
            }
            const dateDisplay = shiftInfo?.date || '?';
            const timeDisplay = shiftInfo ? `${formatTime(shiftInfo.startHour)}-${formatTime(shiftInfo.endHour)}` : '?:00-?:00';
            const card = document.createElement('div'); card.className = 'request-card';
            card.innerHTML = `<div class="request-info"><h4>🤝 シフト交換依頼</h4><p>申請者: ${r.applicant || '不明'}</p><p>シフト: ${dateDisplay} ${timeDisplay}</p><p>現在の担当: ${r.fromEmployee} → 交代先: ${r.targetEmployee}</p><p>メッセージ: ${r.message}</p></div><div class="request-actions"><button class="btn btn-success btn-sm" onclick="approveRequest('swap','${r.id}')">承認</button><button class="btn btn-danger btn-sm" onclick="rejectRequest('swap','${r.id}')">却下</button></div>`;
            c.appendChild(card);
        });
    } else if (state.activeAdminTab === 'leaveRequests') {
        const reqs = state.leaveRequests.filter(r => r.status === 'pending');
        if (!reqs.length) { c.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">承認待ちなし</p>'; return; }
        reqs.forEach(r => {
            const card = document.createElement('div'); card.className = 'request-card';
            
            // 選択されたシフト情報を表示
            let shiftsHtml = '';
            if (r.selectedShifts && r.selectedShifts.length > 0) {
                const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
                shiftsHtml = '<div class="selected-shifts-list">' + 
                    r.selectedShifts.map(s => {
                        const d = new Date(s.date);
                        const badges = [];
                        if (s.isFixed) badges.push('<span class="shift-badge fixed">固定</span>');
                        if (s.overnight) badges.push('<span class="shift-badge overnight">夜勤</span>');
                        return `<div class="shift-item">${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）${formatTime(s.startHour)}-${formatTime(s.endHour)} ${badges.join('')}</div>`;
                    }).join('') + 
                '</div>';
            } else {
                // 従来の開始日〜終了日形式
                shiftsHtml = `<p>期間: ${r.startDate} 〜 ${r.endDate}</p>`;
            }
            
            card.innerHTML = `<div class="request-info"><h4>🏖️ ${r.name} - 有給申請</h4>${shiftsHtml}<p>理由: ${r.reason || '有給休暇'}</p></div><div class="request-actions"><button class="btn btn-success btn-sm" onclick="approveRequest('leave','${r.id}')">承認</button><button class="btn btn-danger btn-sm" onclick="rejectRequest('leave','${r.id}')">却下</button></div>`;
            c.appendChild(card);
        });
    } else if (state.activeAdminTab === 'holidayRequests') {
        const reqs = state.holidayRequests.filter(r => r.status === 'pending');
        if (!reqs.length) { c.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">承認待ちなし</p>'; return; }
        reqs.forEach(r => {
            const card = document.createElement('div'); card.className = 'request-card';
            
            // 選択されたシフト情報を表示
            let shiftsHtml = '';
            if (r.selectedShifts && r.selectedShifts.length > 0) {
                const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
                shiftsHtml = '<div class="selected-shifts-list">' + 
                    r.selectedShifts.map(s => {
                        const d = new Date(s.date);
                        const badges = [];
                        if (s.isFixed) badges.push('<span class="shift-badge fixed">固定</span>');
                        if (s.overnight) badges.push('<span class="shift-badge overnight">夜勤</span>');
                        const timeDisplay = s.originalStartHour !== undefined && (s.startHour !== s.originalStartHour || s.endHour !== s.originalEndHour) 
                            ? `${formatTime(s.startHour)}-${formatTime(s.endHour)} <span class="custom-time">(元: ${formatTime(s.originalStartHour)}-${formatTime(s.originalEndHour)})</span>`
                            : `${formatTime(s.startHour)}-${formatTime(s.endHour)}`;
                        return `<div class="shift-item">${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）${timeDisplay} ${badges.join('')}</div>`;
                    }).join('') + 
                '</div>';
            } else {
                // 従来の開始日〜終了日形式
                shiftsHtml = `<p>期間: ${r.startDate} 〜 ${r.endDate}</p>`;
            }
            
            let swapInfo = r.swapRequested && r.swapPartner ? `<p>シフト交代: ${r.swapPartner}さんと交代</p>` : '<p>シフト交代: なし</p>';
            card.innerHTML = `<div class="request-info"><h4>🏠 ${r.name} - 休日申請</h4>${shiftsHtml}${swapInfo}<p>理由: ${r.reason}</p></div><div class="request-actions"><button class="btn btn-success btn-sm" onclick="approveRequest('holiday','${r.id}')">承認</button><button class="btn btn-danger btn-sm" onclick="rejectRequest('holiday','${r.id}')">却下</button></div>`;
            c.appendChild(card);
        });
    } else if (state.activeAdminTab === 'specialEvents') {
        // 臨時シフト管理
        renderSpecialEventManagement(c);
    } else if (state.activeAdminTab === 'laborCost') {
        renderLaborCostAdmin(c);
    } else if (state.activeAdminTab === 'fixedShiftManage') {
        // 固定シフト管理
        renderFixedShiftManagement(c);
    } else if (state.activeAdminTab === 'employees') {
        c.innerHTML = `<div style="margin-bottom:16px"><button class="btn btn-primary btn-sm" onclick="openAddEmployeeModal()">+ 従業員追加</button></div><div class="employee-list" id="employeeList"></div>`;
        const list = document.getElementById('employeeList');
        const roleNames = { staff: 'スタッフ', shiftLeader: 'シフトリーダー', employee: '社員', manager: 'マネージャー', leader: 'リーダー' };
        const shiftNames = { day: '日勤', evening: '夕勤', night: '夜勤' };
        state.employees.forEach(e => {
            const card = document.createElement('div'); card.className = 'employee-card';
            const roleName = roleNames[e.role] || e.role;
            const shiftName = shiftNames[e.shiftTime] || '';

            // 発注担当分類タグを生成
            let orderCategoriesHtml = '';
            if (e.orderCategories && e.orderCategories.length > 0) {
                orderCategoriesHtml = `<div class="order-categories-display">${e.orderCategories.map(cat => `<span class="order-category-tag">${cat}</span>`).join('')}</div>`;
            }

            card.innerHTML = `<div class="employee-info"><div class="employee-avatar">${e.name.charAt(0)}</div><div><div class="employee-name">${e.name}</div><div class="employee-role">${roleName}${shiftName ? ' / ' + shiftName : ''}</div>${orderCategoriesHtml}</div></div><div class="employee-actions"><button class="btn btn-secondary btn-sm" onclick="openEditEmployeeModal('${e.id}')">✏️ 編集</button><button class="btn btn-danger btn-sm" onclick="deleteEmployee('${e.id}')">削除</button></div>`;
            list.appendChild(card);
        });
    } else if (state.activeAdminTab === 'broadcast') {
        c.innerHTML = `<div style="text-align:center;padding:20px"><p style="margin-bottom:16px;color:var(--text-secondary)">全従業員にメッセージを送信（受信箱に届きます）</p><button class="btn btn-primary" onclick="openModal(document.getElementById('broadcastModalOverlay'))">📢 メッセージ作成</button></div>`;
        renderAnnouncementAdmin(c);
    } else if (state.activeAdminTab === 'settings') {
        c.innerHTML = `<div style="text-align:center;padding:20px"><p style="margin-bottom:16px;color:var(--text-secondary)">管理者設定</p><button class="btn btn-primary" onclick="openModal(document.getElementById('changePinModalOverlay'))">🔑 暗証番号を変更</button>${getPushSettingsHtml()}</div>`;
    } else if (state.activeAdminTab === 'dailyEvents') {
        // 店舗スケジュール管理
        const icons = getEventTypeIcons();
        const typeNames = { sale: 'セール', notice: '連絡事項', training: '研修', inventory: '棚卸', delivery: '特発納品', other: 'その他' };

        // 現在のフィルター状態を取得（初期値は'all'）
        const currentFilter = state.eventTypeFilter || 'all';

        c.innerHTML = `
            <div class="daily-events-header">
                <h3>📅 店舗スケジュール管理</h3>
                <button class="btn btn-primary btn-sm" onclick="openEventModal()">+ イベント追加</button>
            </div>
            <div class="filter-tabs" id="eventFilterTabs">
                <button class="filter-tab ${currentFilter === 'all' ? 'active' : ''}" data-filter="all" onclick="filterEventsByType('all')">すべて</button>
                ${Object.entries(typeNames).map(([key, name]) =>
            `<button class="filter-tab ${currentFilter === key ? 'active' : ''}" data-filter="${key}" onclick="filterEventsByType('${key}')">${icons[key]} ${name}</button>`
        ).join('')}
            </div>
            <div class="daily-events-list" id="dailyEventsList"></div>
        `;

        const list = document.getElementById('dailyEventsList');

        // フィルタリングして開始日順にソート
        let filteredEvents = [...state.dailyEvents];
        if (currentFilter !== 'all') {
            filteredEvents = filteredEvents.filter(e => e.type === currentFilter);
        }
        const sortedEvents = filteredEvents.sort((a, b) => {
            const aDate = a.startDate || a.date;
            const bDate = b.startDate || b.date;
            return new Date(aDate) - new Date(bDate);
        });

        if (sortedEvents.length === 0) {
            list.innerHTML = '<p class="no-events-message">登録されているイベントはありません</p>';
        } else {
            sortedEvents.forEach(e => {
                const icon = icons[e.type] || icons.other;
                const typeName = typeNames[e.type] || 'その他';
                const startDate = e.startDate || e.date;
                const endDate = e.endDate || e.date;
                const startObj = new Date(startDate);
                const endObj = new Date(endDate);
                const dayNames = ['日', '月', '火', '水', '木', '金', '土'];

                // 期間表示（同じ日なら1日のみ、違う日なら期間表示）
                let dateDisplay;
                if (startDate === endDate) {
                    dateDisplay = `${startObj.getMonth() + 1}/${startObj.getDate()}（${dayNames[startObj.getDay()]}）`;
                } else {
                    dateDisplay = `${startObj.getMonth() + 1}/${startObj.getDate()} 〜 ${endObj.getMonth() + 1}/${endObj.getDate()}`;
                }

                const card = document.createElement('div');
                card.className = 'daily-event-card';
                card.innerHTML = `
                    <div class="event-info">
                        <div class="event-header">
                            <span class="event-date">${dateDisplay}</span>
                            <span class="event-type-icon">${icon}</span>
                            <span class="event-title">${e.title}</span>
                        </div>
                        ${e.description ? `<div class="event-description">${e.description}</div>` : ''}
                    </div>
                    <div class="event-actions">
                        <button class="btn btn-secondary btn-sm" onclick="openEditEventModal('${e.id}')">✏️ 編集</button>
                        <button class="btn btn-danger btn-sm" onclick="confirmDeleteEvent('${e.id}')">🗑️ 削除</button>
                    </div>
                `;
                list.appendChild(card);
            });
        }
    } else if (state.activeAdminTab === 'nonDailyAdvice') {
        // 非デイリーアドバイス管理（データはタブを開いた時に取得）
        loadReportDataOnce(['nonDailyAdvice']).then(() => {
            if (state.activeAdminTab === 'nonDailyAdvice') renderNonDailyAdminPanel(c);
        });
    } else if (state.activeAdminTab === 'feedbackStats') {
        // フィードバック集計
        renderFeedbackStats(c);
    } else if (state.activeAdminTab === 'productCategories') {
        // 商品分類管理
        renderProductCategoriesPanel(c);
    } else if (state.activeAdminTab === 'trendReports') {
        // コンビニ3社 新商品ヒット予測レポート管理（データはタブを開いた時に取得）
        loadReportDataOnce(['trendReports']).then(() => {
            if (state.activeAdminTab === 'trendReports') renderTrendReportsAdmin(c);
        });
    } else if (state.activeAdminTab === 'newProductReport') {
        // 週次インテリジェンス（マクロ環境）管理（データはタブを開いた時に取得）
        loadReportDataOnce(['newProductReports']).then(() => {
            if (state.activeAdminTab === 'newProductReport') renderNewProductReportAdmin(c);
        });
    } else if (state.activeAdminTab === 'productResearch') {
        // 新規商品調査レポート管理（データはタブを開いた時に取得）
        loadReportDataOnce(['productResearchReports']).then(() => {
            if (state.activeAdminTab === 'productResearch') renderProductResearchAdmin(c);
        });
    } else if (state.activeAdminTab === 'usageStats') {
        // 利用統計（直近分のみタブを開いた時に取得）
        loadUsageStatsOnce().then(() => {
            if (state.activeAdminTab === 'usageStats') renderUsageStats(c);
        });
    } else if (state.activeAdminTab === 'history') {
        renderRequestHistory(c);
    }
}

// 履歴表示関数
function renderRequestHistory(container) {
    // 処理済みの申請を全て取得
    const changeHistory = state.changeRequests.filter(r => r.status === 'approved' || r.status === 'rejected');
    const swapHistory = state.swapRequests.filter(r => r.status === 'approved' || r.status === 'rejected');
    const leaveHistory = state.leaveRequests.filter(r => r.status === 'approved' || r.status === 'rejected');
    const holidayHistory = state.holidayRequests.filter(r => r.status === 'approved' || r.status === 'rejected');

    // 全ての履歴を一つの配列にまとめ、処理日時で降順ソート
    const allHistory = [
        ...changeHistory.map(r => ({ ...r, type: 'change', processedAt: r.approvedAt || r.rejectedAt || r.createdAt })),
        ...swapHistory.map(r => ({ ...r, type: 'swap', processedAt: r.approvedAt || r.rejectedAt || r.createdAt })),
        ...leaveHistory.map(r => ({ ...r, type: 'leave', processedAt: r.approvedAt || r.rejectedAt || r.createdAt })),
        ...holidayHistory.map(r => ({ ...r, type: 'holiday', processedAt: r.approvedAt || r.rejectedAt || r.createdAt }))
    ].sort((a, b) => new Date(b.processedAt) - new Date(a.processedAt));

    if (!allHistory.length) {
        container.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">処理済みの申請履歴はありません</p>';
        return;
    }

    // フィルタボタンを追加
    container.innerHTML = `
        <div class="history-filters" style="margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-sm history-filter-btn active" data-filter="all">すべて (${allHistory.length})</button>
            <button class="btn btn-sm history-filter-btn" data-filter="change">シフト変更 (${changeHistory.length})</button>
            <button class="btn btn-sm history-filter-btn" data-filter="swap">シフト交代 (${swapHistory.length})</button>
            <button class="btn btn-sm history-filter-btn" data-filter="leave">有給申請 (${leaveHistory.length})</button>
            <button class="btn btn-sm history-filter-btn" data-filter="holiday">休日申請 (${holidayHistory.length})</button>
        </div>
        <div id="historyList"></div>
    `;

    const listEl = document.getElementById('historyList');

    // フィルタボタンのイベント
    container.querySelectorAll('.history-filter-btn').forEach(btn => {
        btn.onclick = () => {
            container.querySelectorAll('.history-filter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            renderHistoryItems(listEl, allHistory, btn.dataset.filter);
        };
    });

    // 初期表示
    renderHistoryItems(listEl, allHistory, 'all');
}

// 履歴アイテムのレンダリング
function renderHistoryItems(container, allHistory, filter) {
    const filtered = filter === 'all' ? allHistory : allHistory.filter(h => h.type === filter);

    if (!filtered.length) {
        container.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px">該当する履歴はありません</p>';
        return;
    }

    container.innerHTML = '';

    filtered.forEach(h => {
        const card = document.createElement('div');
        card.className = `request-card history-card ${h.status}`;

        // ステータスバッジ
        const statusBadge = h.status === 'approved'
            ? '<span class="status-badge approved">✅ 承認済み</span>'
            : '<span class="status-badge rejected">❌ 却下</span>';

        // 処理日時
        const processedAtStr = h.approvedAt || h.rejectedAt
            ? formatDateTime(h.approvedAt || h.rejectedAt)
            : '不明';

        // 申請日時
        const createdAtStr = h.createdAt ? formatDateTime(h.createdAt) : '不明';

        // 処理者
        const processedByStr = h.processedBy || '管理者';

        let content = '';

        if (h.type === 'change') {
            content = `
                <div class="request-info">
                    <h4>🔄 シフト変更申請 ${statusBadge}</h4>
                    <p><strong>申請者:</strong> ${h.applicant || '不明'}</p>
                    <p><strong>変更後:</strong> ${h.newDate} ${formatTime(h.newStartHour)}-${formatTime(h.newEndHour)}</p>
                    <p><strong>理由:</strong> ${h.reason}</p>
                    <div class="history-meta">
                        <p>📅 申請日時: ${createdAtStr}</p>
                        <p>✍️ 処理日時: ${processedAtStr}</p>
                        <p>👤 処理者: ${processedByStr}</p>
                    </div>
                </div>
            `;
        } else if (h.type === 'swap') {
            content = `
                <div class="request-info">
                    <h4>🤝 シフト交代依頼 ${statusBadge}</h4>
                    <p><strong>申請者:</strong> ${h.applicant || '不明'}</p>
                    <p><strong>交代:</strong> ${h.fromEmployee} → ${h.targetEmployee}</p>
                    <p><strong>メッセージ:</strong> ${h.message}</p>
                    <div class="history-meta">
                        <p>📅 申請日時: ${createdAtStr}</p>
                        <p>✍️ 処理日時: ${processedAtStr}</p>
                        <p>👤 処理者: ${processedByStr}</p>
                    </div>
                </div>
            `;
        } else if (h.type === 'leave') {
            content = `
                <div class="request-info">
                    <h4>🏖️ 有給申請 ${statusBadge}</h4>
                    <p><strong>申請者:</strong> ${h.name || '不明'}</p>
                    <p><strong>期間:</strong> ${h.startDate} 〜 ${h.endDate}</p>
                    <p><strong>理由:</strong> ${h.reason}</p>
                    <div class="history-meta">
                        <p>📅 申請日時: ${createdAtStr}</p>
                        <p>✍️ 処理日時: ${processedAtStr}</p>
                        <p>👤 処理者: ${processedByStr}</p>
                    </div>
                </div>
            `;
        } else if (h.type === 'holiday') {
            let swapInfo = h.swapRequested && h.swapPartner ? `<p><strong>シフト交代:</strong> ${h.swapPartner}さんと交代</p>` : '';
            content = `
                <div class="request-info">
                    <h4>🏠 休日申請 ${statusBadge}</h4>
                    <p><strong>申請者:</strong> ${h.name || '不明'}</p>
                    <p><strong>期間:</strong> ${h.startDate} 〜 ${h.endDate}</p>
                    ${swapInfo}
                    <p><strong>理由:</strong> ${h.reason}</p>
                    <div class="history-meta">
                        <p>📅 申請日時: ${createdAtStr}</p>
                        <p>✍️ 処理日時: ${processedAtStr}</p>
                        <p>👤 処理者: ${processedByStr}</p>
                    </div>
                </div>
            `;
        }

        card.innerHTML = content;
        container.appendChild(card);
    });
}

// メッセージ表示
function renderMessages() {
    const c = document.getElementById('messagesContent');
    // 現在の役割で見えるメッセージのみ表示（管理者宛はスタッフモードでは非表示）
    const visibleMessages = state.messages.filter(isMessageVisibleInCurrentRole);
    const all = [...visibleMessages.map(m => ({ ...m, type: 'message' })), ...state.swapRequests.filter(r => r.status === 'pending').map(r => ({ ...r, type: 'swap' }))].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    if (!all.length) { c.innerHTML = '<p style="color:var(--text-muted);text-align:center">メッセージなし</p>'; return; }

    // ヘッダーに全削除ボタンを追加
    c.innerHTML = '<div style="text-align:right;margin-bottom:12px;"><button class="btn btn-danger btn-sm" onclick="clearAllMessages()">🗑️ 全てのメッセージを削除</button></div>';

    all.forEach(m => {
        const card = document.createElement('div'); card.className = 'message-card' + (!m.read ? ' unread' : '');
        if (m.type === 'message') {
            card.innerHTML = `<div class="message-header"><span class="message-from">${m.from}</span><span class="message-date">${formatDateTime(m.createdAt)}</span></div><div class="message-content"><strong>${m.title}</strong><br>${m.content}</div><div class="message-actions"><button class="btn btn-danger btn-sm" onclick="deleteMessage('${m.id}')">削除</button></div>`;
            card.onclick = (e) => { if (e.target.tagName !== 'BUTTON') { m.read = true; saveToFirebase('messages', state.messages); updateMessageBar(); renderMessages(); } };
        } else {
            // シフト情報を取得（固定シフトの場合も対応）
            const shiftInfo = resolveShiftRef(m.shiftId);
            const dateDisplay = shiftInfo?.date || '?';
            const timeDisplay = shiftInfo ? `${formatTime(shiftInfo.startHour)}-${formatTime(shiftInfo.endHour)}` : '?:00-?:00';
            card.innerHTML = `<div class="message-header"><span class="message-from">🤝 シフト交代依頼</span><span class="message-date">${formatDateTime(m.createdAt)}</span></div><div class="message-content"><strong>${m.fromEmployee}</strong>さんから、<strong>${m.targetEmployee}</strong>さんへの依頼<br>シフト: ${dateDisplay} ${timeDisplay}<br>${m.message}</div><div class="message-actions"><button class="btn btn-success btn-sm" onclick="approveRequest('swap','${m.id}')">交代する</button><button class="btn btn-danger btn-sm" onclick="rejectRequest('swap','${m.id}')">お断り</button></div>`;
        }
        c.appendChild(card);
    });
}

// メッセージ削除
function deleteMessage(id) {
    state.messages = state.messages.filter(m => m.id !== id);
    saveToFirebase('messages', state.messages);
    updateMessageBar();
    renderMessages();
}

// 全メッセージ削除
function clearAllMessages() {
    if (confirm('全てのメッセージを削除しますか？')) {
        state.messages = [];
        saveToFirebase('messages', state.messages);
        updateMessageBar();
        renderMessages();
        showToast('全てのメッセージを削除しました。');
    }
}

function render() {
    // 再描画でスクロール位置が飛ばないよう保存・復元する（ズームはCSS変数で自動保持）
    const ganttContainer = document.querySelector('.gantt-container');
    const scrollLeft = ganttContainer ? ganttContainer.scrollLeft : 0;
    const scrollTop = ganttContainer ? ganttContainer.scrollTop : 0;
    renderTimeHeader(); renderGanttBody(formatDate(new Date())); renderLegend(); updatePeriodDisplay(); updateMessageBar(); renderScheduleList();
    renderMyShiftCard();
    markMyShiftBars();
    if (ganttContainer) {
        ganttContainer.scrollLeft = scrollLeft;
        ganttContainer.scrollTop = scrollTop;
    }
    // 初回描画のときだけ現在の時間帯へ横スクロール（以降はユーザーのスクロール位置を復元するだけ）
    if (!ganttInitialScrollDone) {
        ganttInitialScrollDone = true;
        scrollGanttToNow();
    }
}
let ganttInitialScrollDone = false;

// モーダル操作
function openModal(o) { o.classList.add('active'); }
function closeModal(o) { 
    o.classList.remove('active'); 
    // シフトモーダルを閉じる時に固定シフト関連をリセット
    if (o.id === 'modalOverlay') {
        document.getElementById('fixedShift').disabled = false;
        document.getElementById('fixedShiftPeriod').style.display = 'none';
    }
}

function openEditShiftModal(s) {
    // 固定シフトや夜勤継続の場合、元のシフトを取得
    let actualShift = s;
    let actualId = s.id;

    if (s.isFixed) {
        // 固定シフトの場合（IDが fx-123-date または fxo-123-date 形式）
        const parts = s.id.split('-');
        const originalId = parts[1];
        const original = state.fixedShifts.find(f => f.id === originalId);
        if (original) {
            // 夜勤明けの継続バーから開いた時は起点日（前日）を入れる。
            // 継続バーの日付のまま保存すると、固定シフトの曜日が1日ずれてしまう
            actualShift = { ...original, date: resolveShiftOriginDate(s) };
            actualId = originalId;
        }
    } else if (s.isOvernightContinuation && s.id.startsWith('on-')) {
        // 夜勤継続の場合（IDが on-123 形式）
        const originalId = s.id.replace('on-', '');
        const original = state.shifts.find(x => x.id === originalId);
        if (original) {
            actualShift = original;
            actualId = originalId;
        }
    }

    state.editingShiftId = actualId;
    document.getElementById('shiftModalTitle').textContent = s.isFixed ? '固定シフト編集' : 'シフト編集';
    document.getElementById('shiftSubmitBtn').textContent = '更新';
    document.getElementById('editShiftId').value = actualId;
    document.getElementById('shiftDate').value = actualShift.date || s.date;
    updateShiftDateDay();
    document.getElementById('shiftName').value = actualShift.name;
    document.getElementById('shiftStart').value = actualShift.startHour;
    document.getElementById('shiftEnd').value = actualShift.endHour;
    document.getElementById('overnightShift').checked = actualShift.overnight || false;
    document.getElementById('fixedShift').checked = s.isFixed || false;
    
    // 固定シフトの場合は有効期間セクションを表示し、値を設定
    const fixedShiftPeriod = document.getElementById('fixedShiftPeriod');
    if (s.isFixed) {
        fixedShiftPeriod.style.display = 'block';
        document.getElementById('fixedShift').disabled = true; // 固定シフト編集時はチェックを外せない
        document.getElementById('fixedStartDate').value = actualShift.startDate || '';
        if (actualShift.endDate) {
            document.getElementById('fixedNoEndDate').checked = false;
            document.getElementById('fixedEndDate').value = actualShift.endDate;
            document.getElementById('fixedEndDate').disabled = false;
        } else {
            document.getElementById('fixedNoEndDate').checked = true;
            document.getElementById('fixedEndDate').value = '';
            document.getElementById('fixedEndDate').disabled = true;
        }
    } else {
        fixedShiftPeriod.style.display = 'none';
        document.getElementById('fixedShift').disabled = false; // 通常シフト編集時は固定シフトに変換可能
        document.getElementById('fixedStartDate').value = actualShift.date || s.date;
        document.getElementById('fixedNoEndDate').checked = true;
        document.getElementById('fixedEndDate').value = '';
        document.getElementById('fixedEndDate').disabled = true;
    }
    
    document.querySelectorAll('.color-option').forEach(o => { o.classList.toggle('selected', o.dataset.color === actualShift.color); });
    state.selectedColor = actualShift.color;
    openModal(document.getElementById('modalOverlay'));
}

function openChangeModal() {
    const sel = document.getElementById('changeShiftSelect');
    sel.innerHTML = '<option value="">先に申請者を選択してください</option>';

    // 申請者を選択時にシフトをフィルタリング
    document.getElementById('changeApplicant').value = '';

    document.getElementById('changeDate').value = formatDate(new Date());
    document.getElementById('changeStart').value = 9;
    document.getElementById('changeEnd').value = 17;
    document.getElementById('changeOvernight').checked = false;
    openModal(document.getElementById('changeModalOverlay'));
}

// 申請者に該当するシフトのみをドロップダウンに表示
function updateChangeShiftOptions(applicantName) {
    const sel = document.getElementById('changeShiftSelect');
    sel.innerHTML = '<option value="">選択してください</option>';

    if (!applicantName) {
        sel.innerHTML = '<option value="">先に申請者を選択してください</option>';
        return;
    }

    // 対象の日: 今日から4週間ぶん＋いま表示している週
    const dates = new Set();
    const addRange = (from, days) => {
        for (let i = 0; i < days; i++) {
            const d = new Date(from);
            d.setDate(d.getDate() + i);
            dates.add(formatDate(d));
        }
    };
    const todayStr = formatDate(new Date());
    addRange(new Date(), 28);
    addRange(state.currentWeekStart, 7);
    const weekStartStr = formatDate(state.currentWeekStart);
    const weekEnd = new Date(state.currentWeekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const weekEndStr = formatDate(weekEnd);

    const pendingIds = new Set(state.changeRequests.filter(r => r.status === 'pending').map(r => r.originalShiftId));
    const options = [];
    const push = (value, date, startHour, endHour, overnight, isFixed) => {
        options.push({
            value, date, startHour,
            label: `${date} ${formatTime(startHour)}-${overnight ? '翌' : ''}${formatTime(endHour)}${isFixed ? ' [固定]' : ''}${pendingIds.has(value) ? '（申請中）' : ''}`
        });
    };

    // 通常シフト（申請者のみ・有給処理用の隠しシフトは除外）。今日以降と、表示中の週のもの
    state.shifts.filter(s => s.name === applicantName && !s.hidden && !s.isLeaveOverride &&
        (s.date >= todayStr || (s.date >= weekStartStr && s.date <= weekEndStr))
    ).forEach(s => push(s.id, s.date, s.startHour, s.endHour, !!s.overnight, false));

    // 固定シフト（申請者のみ）。シフト表に実際に出るものだけを、その日の変更後の時刻で並べる
    // （有効期間の外・臨時シフト日・休日にした日・「前日から開始」に移した日は出さない）
    const index = buildShiftIndex();
    dates.forEach(dateStr => {
        collectDayShifts(dateStr, index).forEach(s => {
            if (!s.isFixed || s.isOvernightContinuation || s.isDayOff || s.name !== applicantName) return;
            push(s.id, dateStr, s.startHour, s.endHour, !!s.overnight, true);
        });
    });

    options.sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour);
    options.forEach(opt => {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        sel.appendChild(o);
    });
}

function openSwapModal() {
    const sel = document.getElementById('swapShiftSelect');
    sel.innerHTML = '<option value="">先に申請者を選択してください</option>';

    // 申請者を選択時にシフトをフィルタリング
    document.getElementById('swapApplicant').value = '';

    openModal(document.getElementById('swapModalOverlay'));
}

// 申請者に該当するシフトのみをドロップダウンに表示（交代依頼用）
function updateSwapShiftOptions(applicantName) {
    const sel = document.getElementById('swapShiftSelect');
    sel.innerHTML = '<option value="">選択してください</option>';

    if (!applicantName) {
        sel.innerHTML = '<option value="">先に申請者を選択してください</option>';
        return;
    }

    // 通常シフトを追加（申請者のみ・有給処理用の隠しシフトは除外）
    state.shifts.filter(s => s.name === applicantName && !s.hidden && !s.isLeaveOverride).forEach(s => {
        const o = document.createElement('option');
        o.value = s.id;
        o.textContent = `${s.date} ${formatTime(s.startHour)}-${formatTime(s.endHour)}`;
        sel.appendChild(o);
    });

    // 現在の週の固定シフトも追加（申請者のみ）
    for (let i = 0; i < 7; i++) {
        const d = new Date(state.currentWeekStart);
        d.setDate(d.getDate() + i);
        const dateStr = formatDate(d);
        const dayOfWeek = d.getDay();
        state.fixedShifts.filter(f => f.dayOfWeek === dayOfWeek && f.name === applicantName).forEach(f => {
            const virtualId = `fx-${f.id}-${dateStr}`;
            const o = document.createElement('option');
            o.value = virtualId;
            o.textContent = `${dateStr} ${formatTime(f.startHour)}-${formatTime(f.endHour)} [固定]`;
            sel.appendChild(o);
        });
    }
}

// 時刻選択肢（15分単位）
function initTimeSelects() {
    [{ id: 'shiftStart', max: 23.75 }, { id: 'shiftEnd', min: 0.25, max: 24 }, { id: 'changeStart', max: 23.75 }, { id: 'changeEnd', min: 0.25, max: 24 }].forEach(({ id, min = 0, max }) => {
        const s = document.getElementById(id); if (!s) return;
        for (let i = min; i <= max; i += 0.25) {
            const o = document.createElement('option');
            o.value = i;
            o.textContent = formatTime(i);
            s.appendChild(o);
        }
    });
    document.getElementById('shiftStart').value = 9;
    document.getElementById('shiftEnd').value = 17;
    document.getElementById('changeStart').value = 9;
    document.getElementById('changeEnd').value = 17;
}

// イベント設定
function initEventListeners() {
    // 週ナビは表の上下に2組あるので data-week-nav でまとめて束ねる
    const navHandlers = { prev: goToPrevWeek, next: goToNextWeek, today: goToThisWeek };
    document.querySelectorAll('[data-week-nav]').forEach(b => { b.onclick = navHandlers[b.dataset.weekNav]; });
    document.getElementById('roleToggle').onclick = toggleRole;
    initHeaderMenus();
    document.querySelectorAll('.admin-tab').forEach(t => t.onclick = () => { document.querySelectorAll('.admin-tab').forEach(x => x.classList.remove('active')); t.classList.add('active'); state.activeAdminTab = t.dataset.tab; updateAdminMenuTriggerLabel(); closeAdminMenuModal(); renderAdminPanel(); });

    // 管理者メニュー（ポップアップ）開閉
    const adminMenuTrigger = document.getElementById('adminMenuTrigger');
    const adminMenuModalOverlay = document.getElementById('adminMenuModalOverlay');
    const adminMenuModalClose = document.getElementById('adminMenuModalClose');
    if (adminMenuTrigger) adminMenuTrigger.onclick = openAdminMenuModal;
    if (adminMenuModalClose) adminMenuModalClose.onclick = closeAdminMenuModal;
    if (adminMenuModalOverlay) adminMenuModalOverlay.onclick = (e) => { if (e.target === adminMenuModalOverlay) closeAdminMenuModal(); };
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && adminMenuModalOverlay && adminMenuModalOverlay.classList.contains('active')) closeAdminMenuModal(); });
    updateAdminMenuTriggerLabel();

    document.getElementById('addShiftBtn').onclick = () => {
        state.editingShiftId = null;
        document.getElementById('shiftModalTitle').textContent = 'シフト追加';
        document.getElementById('shiftSubmitBtn').textContent = '追加';
        document.getElementById('editShiftId').value = '';
        document.getElementById('shiftDate').value = formatDate(new Date());
        updateShiftDateDay();
        document.getElementById('shiftName').value = '';
        // 前回の入力や編集中だった時刻が残らないよう、開くたびに初期値へ戻す
        document.getElementById('shiftStart').value = 9;
        document.getElementById('shiftEnd').value = 17;
        document.getElementById('overnightShift').checked = false;
        document.getElementById('fixedShift').checked = false;
        document.getElementById('fixedShiftPeriod').style.display = 'none';
        document.getElementById('fixedStartDate').value = '';
        document.getElementById('fixedEndDate').value = '';
        document.getElementById('fixedNoEndDate').checked = true;
        document.getElementById('fixedEndDate').disabled = true;
        document.querySelectorAll('.color-option').forEach((o, i) => o.classList.toggle('selected', i === 0));
        state.selectedColor = '#6366f1';
        openModal(document.getElementById('modalOverlay'));
    };

    // 固定シフトチェックボックスのトグル
    document.getElementById('fixedShift').onchange = (e) => {
        const periodDiv = document.getElementById('fixedShiftPeriod');
        periodDiv.style.display = e.target.checked ? 'block' : 'none';
        if (e.target.checked) {
            // 開始日のデフォルトを選択された日付に
            const shiftDate = document.getElementById('shiftDate').value;
            if (shiftDate && !document.getElementById('fixedStartDate').value) {
                document.getElementById('fixedStartDate').value = shiftDate;
            }
        }
    };

    // 終了日なしチェックボックスのトグル
    document.getElementById('fixedNoEndDate').onchange = (e) => {
        const endDateInput = document.getElementById('fixedEndDate');
        endDateInput.disabled = e.target.checked;
        if (e.target.checked) {
            endDateInput.value = '';
        }
    };

    // 日付変更時に曜日を表示
    document.getElementById('shiftDate').onchange = updateShiftDateDay;

    document.getElementById('modalClose').onclick = () => closeModal(document.getElementById('modalOverlay'));
    document.getElementById('cancelBtn').onclick = () => closeModal(document.getElementById('modalOverlay'));
    document.getElementById('modalOverlay').onclick = e => { if (e.target.id === 'modalOverlay') closeModal(document.getElementById('modalOverlay')); };

    document.getElementById('requestChangeBtn').onclick = openChangeModal;
    document.getElementById('changeModalClose').onclick = () => closeModal(document.getElementById('changeModalOverlay'));
    document.getElementById('changeCancelBtn').onclick = () => closeModal(document.getElementById('changeModalOverlay'));
    document.getElementById('changeModalOverlay').onclick = e => { if (e.target.id === 'changeModalOverlay') closeModal(document.getElementById('changeModalOverlay')); };
    document.getElementById('changeShiftSelect').onchange = e => {
        const shiftData = resolveShiftRef(e.target.value);
        if (shiftData) {
            document.getElementById('changeDate').value = shiftData.date;
            document.getElementById('changeStart').value = shiftData.startHour;
            document.getElementById('changeEnd').value = shiftData.endHour;
            document.getElementById('changeOvernight').checked = shiftData.overnight;
        }
    };

    // 申請者選択時にシフトドロップダウンを更新
    document.getElementById('changeApplicant').onchange = e => {
        updateChangeShiftOptions(e.target.value);
    };

    document.getElementById('shiftSwapBtn').onclick = openSwapModal;
    document.getElementById('swapModalClose').onclick = () => closeModal(document.getElementById('swapModalOverlay'));
    document.getElementById('swapCancelBtn').onclick = () => closeModal(document.getElementById('swapModalOverlay'));
    document.getElementById('swapModalOverlay').onclick = e => { if (e.target.id === 'swapModalOverlay') closeModal(document.getElementById('swapModalOverlay')); };

    // 申請者選択時にシフトドロップダウンを更新（交代依頼用）
    document.getElementById('swapApplicant').onchange = e => {
        updateSwapShiftOptions(e.target.value);
    };

    document.getElementById('requestLeaveBtn').onclick = () => { 
        document.getElementById('leaveName').value = '';
        document.getElementById('leaveShiftList').innerHTML = '<p class="no-shift-message">申請者を選択してください</p>';
        openModal(document.getElementById('leaveModalOverlay')); 
    };
    document.getElementById('leaveModalClose').onclick = () => closeModal(document.getElementById('leaveModalOverlay'));
    document.getElementById('leaveCancelBtn').onclick = () => closeModal(document.getElementById('leaveModalOverlay'));
    document.getElementById('leaveModalOverlay').onclick = e => { if (e.target.id === 'leaveModalOverlay') closeModal(document.getElementById('leaveModalOverlay')); };

    // 休日申請モーダル
    document.getElementById('requestHolidayBtn').onclick = () => {
        document.getElementById('holidayName').value = '';
        document.getElementById('holidayShiftList').innerHTML = '<p class="no-shift-message">申請者を選択してください</p>';
        document.getElementById('holidayTimeRangeGroup').style.display = 'none';
        document.getElementById('holidaySwapPartnerGroup').style.display = 'none';
        document.querySelectorAll('input[name="holidaySwapRequested"]').forEach(r => {
            if (r.value === 'no') r.checked = true;
        });
        openModal(document.getElementById('holidayModalOverlay'));
    };
    document.getElementById('holidayModalClose').onclick = () => closeModal(document.getElementById('holidayModalOverlay'));
    document.getElementById('holidayCancelBtn').onclick = () => closeModal(document.getElementById('holidayModalOverlay'));
    document.getElementById('holidayModalOverlay').onclick = e => { if (e.target.id === 'holidayModalOverlay') closeModal(document.getElementById('holidayModalOverlay')); };

    // シフト交代の有無でフィールドの表示切り替え
    document.querySelectorAll('input[name="holidaySwapRequested"]').forEach(radio => {
        radio.onchange = () => {
            const isYes = document.querySelector('input[name="holidaySwapRequested"]:checked').value === 'yes';
            document.getElementById('holidaySwapPartnerGroup').style.display = isYes ? 'block' : 'none';
        };
    });


    document.getElementById('pinModalClose').onclick = () => closeModal(document.getElementById('pinModalOverlay'));
    document.getElementById('pinCancelBtn').onclick = () => closeModal(document.getElementById('pinModalOverlay'));
    document.getElementById('pinModalOverlay').onclick = e => { if (e.target.id === 'pinModalOverlay') closeModal(document.getElementById('pinModalOverlay')); };
    document.getElementById('pinForm').onsubmit = e => { e.preventDefault(); if (verifyPin(document.getElementById('adminPin').value)) { closeModal(document.getElementById('pinModalOverlay')); switchToAdmin(); } else { document.getElementById('pinError').style.display = 'block'; document.getElementById('adminPin').value = ''; } };

    document.getElementById('viewMessagesBtn').onclick = () => { trackUsage('view_messages', '匿名'); renderMessages(); openModal(document.getElementById('messagesModalOverlay')); };
    document.getElementById('messagesModalClose').onclick = () => closeModal(document.getElementById('messagesModalOverlay'));
    document.getElementById('messagesModalOverlay').onclick = e => { if (e.target.id === 'messagesModalOverlay') closeModal(document.getElementById('messagesModalOverlay')); };

    document.getElementById('employeeModalClose').onclick = () => closeModal(document.getElementById('employeeModalOverlay'));
    document.getElementById('employeeCancelBtn').onclick = () => closeModal(document.getElementById('employeeModalOverlay'));
    document.getElementById('employeeModalOverlay').onclick = e => { if (e.target.id === 'employeeModalOverlay') closeModal(document.getElementById('employeeModalOverlay')); };
    document.getElementById('employeeForm').onsubmit = e => {
        e.preventDefault();

        // 発注担当分類を取得
        const orderCategories = [];
        document.querySelectorAll('input[name="orderCategory"]:checked').forEach(cb => {
            orderCategories.push(cb.value);
        });

        const employeeData = {
            name: document.getElementById('employeeName').value.trim(),
            role: document.getElementById('employeeRole').value,
            shiftTime: document.getElementById('employeeShiftTime').value,
            orderCategories: orderCategories
        };

        const editId = document.getElementById('editEmployeeId').value;
        if (editId) {
            // 編集モード
            updateEmployee(editId, employeeData);
            showToast('従業員情報を更新しました');
        } else {
            // 追加モード
            addEmployee(employeeData);
            showToast('従業員を追加しました');
        }

        closeModal(document.getElementById('employeeModalOverlay'));
        document.getElementById('employeeForm').reset();
        document.getElementById('editEmployeeId').value = '';
    };

    // 臨時シフト（特別イベント）モーダルのイベントリスナー
    document.getElementById('specialEventModalClose').onclick = () => closeModal(document.getElementById('specialEventModalOverlay'));
    document.getElementById('specialEventCancelBtn').onclick = () => closeModal(document.getElementById('specialEventModalOverlay'));
    document.getElementById('specialEventModalOverlay').onclick = e => { if (e.target.id === 'specialEventModalOverlay') closeModal(document.getElementById('specialEventModalOverlay')); };
    document.getElementById('specialEventForm').onsubmit = e => {
        e.preventDefault();
        const id = document.getElementById('editSpecialEventId').value;
        const d = {
            date: document.getElementById('specialEventDate').value,
            eventName: document.getElementById('specialEventName').value.trim(),
            description: document.getElementById('specialEventDescription').value.trim(),
            suppressFixed: document.getElementById('suppressFixedShifts').checked
        };
        if (!d.date || !d.eventName) { alert('日付とイベント名を入力してください'); return; }
        
        // 重複チェック（編集時は自身を除外）
        const duplicate = state.specialEvents.find(x => x.date === d.date && x.id !== id);
        if (duplicate) { alert('この日付には既にイベントが登録されています'); return; }
        
        if (id) {
            updateSpecialEvent(id, d);
            showToast('イベントを更新しました');
        } else {
            addSpecialEvent(d);
            showToast('イベント日を追加しました。\nこの日のシフトは「シフト追加」から個別に登録してください。');
        }
        closeModal(document.getElementById('specialEventModalOverlay'));
        document.getElementById('specialEventForm').reset();
    };

    // ========================================
    // タスクモーダルのイベントハンドラー
    // ========================================
    document.getElementById('taskModalClose').onclick = () => closeModal(document.getElementById('taskModalOverlay'));
    document.getElementById('taskModalCancelBtn').onclick = () => closeModal(document.getElementById('taskModalOverlay'));
    document.getElementById('taskModalOverlay').onclick = e => { if (e.target.id === 'taskModalOverlay') closeModal(document.getElementById('taskModalOverlay')); };
    
    document.getElementById('addTaskBtn').onclick = () => handleAddOrUpdateTask();
    
    // タスクカラー選択
    document.querySelectorAll('#taskColorPicker .task-color-option').forEach(btn => {
        btn.onclick = (e) => {
            e.preventDefault();
            selectedTaskColor = btn.dataset.color;
            document.querySelectorAll('#taskColorPicker .task-color-option').forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
        };
    });

    document.getElementById('broadcastModalClose').onclick = () => closeModal(document.getElementById('broadcastModalOverlay'));
    document.getElementById('broadcastCancelBtn').onclick = () => closeModal(document.getElementById('broadcastModalOverlay'));
    document.getElementById('broadcastModalOverlay').onclick = e => { if (e.target.id === 'broadcastModalOverlay') closeModal(document.getElementById('broadcastModalOverlay')); };
    document.getElementById('broadcastForm').onsubmit = e => { e.preventDefault(); sendBroadcast(document.getElementById('broadcastTitle').value.trim(), document.getElementById('broadcastMessage').value.trim()); closeModal(document.getElementById('broadcastModalOverlay')); document.getElementById('broadcastForm').reset(); showToast('全従業員にメッセージを送信しました'); };

    // ログイン時お知らせ（閲覧・投稿）
    document.getElementById('announcementViewClose').onclick = () => closeModal(document.getElementById('announcementViewOverlay'));
    document.getElementById('announcementAckBtn').onclick = ackAnnouncements;
    document.getElementById('announcementModalClose').onclick = () => closeModal(document.getElementById('announcementModalOverlay'));
    document.getElementById('announcementCancelBtn').onclick = () => closeModal(document.getElementById('announcementModalOverlay'));
    document.getElementById('announcementModalOverlay').onclick = e => { if (e.target.id === 'announcementModalOverlay') closeModal(document.getElementById('announcementModalOverlay')); };
    document.getElementById('announcementForm').onsubmit = e => {
        e.preventDefault();
        postAnnouncement(document.getElementById('announcementTitle').value.trim(), document.getElementById('announcementBody').value.trim());
        closeModal(document.getElementById('announcementModalOverlay'));
        document.getElementById('announcementForm').reset();
    };

    document.querySelectorAll('.color-option').forEach(o => o.onclick = (e) => { 
        e.preventDefault();
        e.stopPropagation();
        const color = o.dataset.color;
        // 色が正しく取得できた場合のみ処理
        if (color && color.startsWith('#')) {
            document.querySelectorAll('.color-option').forEach(x => x.classList.remove('selected')); 
            o.classList.add('selected'); 
            state.selectedColor = color;
        }
    });

    document.getElementById('shiftForm').onsubmit = e => {
        e.preventDefault();
        const id = document.getElementById('editShiftId').value;
        const isFixedChecked = document.getElementById('fixedShift').checked;
        // 色のバリデーション - 正しくない場合はデフォルト色を使用
        const validColor = (state.selectedColor && state.selectedColor.startsWith('#') && state.selectedColor.length >= 4) ? state.selectedColor : '#6366f1';
        const d = { date: document.getElementById('shiftDate').value, name: document.getElementById('shiftName').value, startHour: +document.getElementById('shiftStart').value, endHour: +document.getElementById('shiftEnd').value, color: validColor, overnight: document.getElementById('overnightShift').checked };
        if (!d.overnight && d.startHour >= d.endHour) { alert('終了時刻は開始時刻より後に'); return; }
        if (d.overnight && d.startHour <= d.endHour) { alert('夜勤は終了時刻を翌日の時刻に'); return; }

        // 同じ人の勤務と重なる時は確かめる（わざと重ねる場合もあるので止めはしない）
        const overlaps = findShiftOverlaps(d.name, d.date, d.startHour, d.endHour, d.overnight, o => {
            if (!id) return false;
            const oid = String(o.id);
            return oid === id || oid === `on-${id}` || oid.startsWith(`fx-${id}-`) || oid.startsWith(`fxo-${id}-`);
        });
        if (overlaps.length && !confirm(`${d.name}さんの次の勤務と時間が重なっています。\n\n${overlaps.join('\n')}\n\nこのまま登録しますか？`)) return;

        // 固定シフトの場合、有効期間を追加
        if (isFixedChecked) {
            const fixedStartDate = document.getElementById('fixedStartDate').value;
            const fixedNoEndDate = document.getElementById('fixedNoEndDate').checked;
            const fixedEndDate = document.getElementById('fixedEndDate').value;
            
            d.fixedStartDate = fixedStartDate || null;
            d.fixedEndDate = fixedNoEndDate ? null : (fixedEndDate || null);
        }

        if (id) {
            // 編集の場合：固定シフトか通常シフトかを判定
            const isCurrentlyFixedShift = state.fixedShifts.some(s => s.id === id);
            const isCurrentlyNormalShift = state.shifts.some(s => s.id === id);
            
            if (isCurrentlyFixedShift) {
                // 固定シフトの編集時も有効期間を取得
                const fixedStartDate = document.getElementById('fixedStartDate').value;
                const fixedNoEndDate = document.getElementById('fixedNoEndDate').checked;
                const fixedEndDate = document.getElementById('fixedEndDate').value;
                d.fixedStartDate = fixedStartDate || null;
                d.fixedEndDate = fixedNoEndDate ? null : (fixedEndDate || null);
                updateFixedShift(id, d);
            } else if (isCurrentlyNormalShift && isFixedChecked) {
                // 通常シフトを固定シフトに変換する場合
                // 1. 通常シフトを削除
                deleteShift(id);
                // 2. 固定シフトとして新規追加
                addFixedShift(d);
            } else {
                updateShift(id, d);
            }
        } else if (isFixedChecked) {
            addFixedShift(d);
        } else {
            addShift(d);
        }
        closeModal(document.getElementById('modalOverlay'));
        document.getElementById('shiftForm').reset();
        // 有効期間セクションを非表示に戻す
        document.getElementById('fixedShiftPeriod').style.display = 'none';
        document.getElementById('fixedNoEndDate').checked = true;
    };

    document.getElementById('changeForm').onsubmit = e => {
        e.preventDefault();
        const applicant = document.getElementById('changeApplicant').value;
        const d = { applicant, originalShiftId: document.getElementById('changeShiftSelect').value, newDate: document.getElementById('changeDate').value, newStartHour: +document.getElementById('changeStart').value, newEndHour: +document.getElementById('changeEnd').value, newOvernight: document.getElementById('changeOvernight').checked, reason: document.getElementById('changeReason').value.trim() };
        if (!d.newOvernight && d.newStartHour >= d.newEndHour) { alert('終了時刻は開始時刻より後に（夜勤の場合は「夜勤」にチェック）'); return; }
        if (d.newOvernight && d.newStartHour <= d.newEndHour) { alert('夜勤は終了時刻を翌日の時刻に'); return; }
        // 同じシフトへの申請が承認待ちのうちは、重ねて出せないようにする
        if (state.changeRequests.some(r => r.status === 'pending' && r.originalShiftId === d.originalShiftId)) {
            alert('このシフトには、すでに承認待ちの変更申請があります。\n結果が出てから、もう一度申請してください。');
            return;
        }
        addChangeRequest(d);
        closeModal(document.getElementById('changeModalOverlay'));
        document.getElementById('changeForm').reset();
        showToast('シフト変更申請を送信しました');
    };

    document.getElementById('swapForm').onsubmit = e => {
        e.preventDefault();
        const applicant = document.getElementById('swapApplicant').value;
        const sid = document.getElementById('swapShiftSelect').value;

        // 固定シフトの場合はIDから元のシフト情報を取得
        let shiftName;
        if (sid.startsWith('fx-')) {
            const parts = sid.split('-');
            const originalId = parts[1];
            const fixed = state.fixedShifts.find(f => f.id === originalId);
            shiftName = fixed ? fixed.name : '不明';
        } else {
            const s = state.shifts.find(x => x.id === sid);
            shiftName = s ? s.name : '不明';
        }

        addSwapRequest({ applicant, shiftId: sid, fromEmployee: shiftName, targetEmployee: document.getElementById('swapTargetEmployee').value, message: document.getElementById('swapMessage').value.trim() });
        closeModal(document.getElementById('swapModalOverlay'));
        document.getElementById('swapForm').reset();
        showToast('シフト交代依頼を送信しました');
    };

    document.getElementById('leaveForm').onsubmit = e => {
        e.preventDefault();
        const name = document.getElementById('leaveName').value;
        
        // 選択されたシフトを取得
        const selectedShifts = [];
        document.querySelectorAll('#leaveShiftList .shift-selection-checkbox:checked').forEach(cb => {
            const item = cb.closest('.shift-selection-item');
            const shiftData = JSON.parse(item.dataset.shiftInfo);
            selectedShifts.push(shiftData);
        });
        
        if (selectedShifts.length === 0) {
            alert('有給を取得したいシフトを1つ以上選択してください');
            return;
        }
        
        // 複数シフトの有給申請を作成
        addLeaveRequestMultiple(name, selectedShifts);
        closeModal(document.getElementById('leaveModalOverlay'));
        document.getElementById('leaveForm').reset();
        document.getElementById('leaveShiftList').innerHTML = '<p class="no-shift-message">申請者を選択してください</p>';
        showToast('有給申請を送信しました');
    };

    document.getElementById('holidayForm').onsubmit = e => {
        e.preventDefault();
        const name = document.getElementById('holidayName').value;
        const swapRequested = document.querySelector('input[name="holidaySwapRequested"]:checked').value === 'yes';
        
        // 選択されたシフトを取得
        const selectedShifts = [];
        document.querySelectorAll('#holidayShiftList .shift-selection-checkbox:checked').forEach(cb => {
            const item = cb.closest('.shift-selection-item');
            const shiftData = JSON.parse(item.dataset.shiftInfo);
            selectedShifts.push(shiftData);
        });
        
        if (selectedShifts.length === 0) {
            alert('休日を申請したいシフトを1つ以上選択してください');
            return;
        }
        
        // 時間帯指定の取得
        const customStartTime = document.getElementById('holidayStartTime').value;
        const customEndTime = document.getElementById('holidayEndTime').value;
        
        if (swapRequested && !document.getElementById('holidaySwapPartner').value) { 
            alert('シフト交代相手を選択してください'); 
            return; 
        }
        
        // 複数シフトの休日申請を作成
        addHolidayRequestMultiple(name, selectedShifts, {
            swapRequested: swapRequested,
            swapPartner: swapRequested ? document.getElementById('holidaySwapPartner').value : null,
            reason: document.getElementById('holidayReason').value.trim(),
            customStartTime: customStartTime || null,
            customEndTime: customEndTime || null
        });
        closeModal(document.getElementById('holidayModalOverlay'));
        document.getElementById('holidayForm').reset();
        document.getElementById('holidayShiftList').innerHTML = '<p class="no-shift-message">申請者を選択してください</p>';
        document.getElementById('holidayTimeRangeGroup').style.display = 'none';
        showToast('休日申請を送信しました');
    };

    document.onkeydown = e => { if (e.key === 'Escape') document.querySelectorAll('.modal-overlay').forEach(m => closeModal(m)); };

    // 暗証番号変更モーダル
    document.getElementById('changePinModalClose').onclick = () => closeModal(document.getElementById('changePinModalOverlay'));
    document.getElementById('changePinCancelBtn').onclick = () => closeModal(document.getElementById('changePinModalOverlay'));
    document.getElementById('changePinModalOverlay').onclick = e => { if (e.target.id === 'changePinModalOverlay') closeModal(document.getElementById('changePinModalOverlay')); };
    document.getElementById('changePinForm').onsubmit = e => {
        e.preventDefault();
        const current = document.getElementById('currentPin').value;
        const newPin = document.getElementById('newPin').value;
        const confirm = document.getElementById('confirmPin').value;
        const errEl = document.getElementById('changePinError');
        if (current !== CONFIG.ADMIN_PIN) { errEl.textContent = '現在の暗証番号が違います'; errEl.style.display = 'block'; return; }
        if (newPin !== confirm) { errEl.textContent = '新しい暗証番号が一致しません'; errEl.style.display = 'block'; return; }
        if (newPin.length !== 4) { errEl.textContent = '暗証番号は4桁で入力してください'; errEl.style.display = 'block'; return; }
        CONFIG.ADMIN_PIN = newPin;
        database.ref('settings/adminPin').set(newPin);
        closeModal(document.getElementById('changePinModalOverlay'));
        document.getElementById('changePinForm').reset();
        errEl.style.display = 'none';
        showToast('暗証番号を変更しました');
    };
}

// ========================================
// ズーム機能
// ========================================
function setZoom(level) {
    // 50% - 150% の範囲に制限
    state.zoomLevel = Math.min(150, Math.max(50, level));
    applyZoom();

    // UI更新
    const slider = document.getElementById('zoomSlider');
    const value = document.getElementById('zoomValue');
    if (slider) slider.value = state.zoomLevel;
    if (value) value.textContent = `${state.zoomLevel}%`;
}

function applyZoom() {
    const ganttContainer = document.querySelector('.gantt-container');
    if (!ganttContainer) return;

    const scale = state.zoomLevel / 100;
    const baseWidth = window.innerWidth <= 768 ? 38 : 50;
    const newWidth = Math.round(baseWidth * scale);
    // ラベル列の幅は CSS の .gantt-date-label と揃える（スマホ 84px / PC 120px）
    const minWidth = Math.round((window.innerWidth <= 768 ? 84 : 120) + (newWidth * 24));

    // CSS変数2つの更新だけで全セル・全行に反映される（ピンチ中の全セル書き込みを避ける）
    // コンテナに設定するため、ガント再描画後もズームが保持される
    ganttContainer.style.setProperty('--cell-w', `${newWidth}px`);
    ganttContainer.style.setProperty('--gantt-min-w', `${minWidth}px`);
}

function initZoomControls() {
    const zoomIn = document.getElementById('zoomIn');
    const zoomOut = document.getElementById('zoomOut');
    const zoomSlider = document.getElementById('zoomSlider');
    const zoomReset = document.getElementById('zoomReset');

    if (zoomIn) {
        zoomIn.onclick = () => setZoom(state.zoomLevel + 10);
    }

    if (zoomOut) {
        zoomOut.onclick = () => setZoom(state.zoomLevel - 10);
    }

    if (zoomSlider) {
        zoomSlider.oninput = (e) => setZoom(parseInt(e.target.value));
    }

    if (zoomReset) {
        zoomReset.onclick = () => setZoom(100);
    }

    // ピンチジェスチャー対応（モバイル）
    let lastTouchDistance = 0;
    let isPinching = false;
    const ganttContainer = document.querySelector('.gantt-container');

    if (ganttContainer) {
        // タッチ開始時
        ganttContainer.addEventListener('touchstart', (e) => {
            if (e.touches.length === 2) {
                isPinching = true;
                lastTouchDistance = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
                // 2本指タッチの場合はデフォルト動作を防止
                e.preventDefault();
            }
        }, { passive: false });

        // タッチ移動時（ピンチズーム）
        ganttContainer.addEventListener('touchmove', (e) => {
            if (e.touches.length === 2 && isPinching) {
                // ブラウザのデフォルトピンチズームを防止
                e.preventDefault();

                const currentDistance = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );

                if (lastTouchDistance > 0) {
                    const delta = (currentDistance - lastTouchDistance) / 3;
                    setZoom(state.zoomLevel + delta);
                }

                lastTouchDistance = currentDistance;
            }
        }, { passive: false });

        // タッチ終了時
        ganttContainer.addEventListener('touchend', (e) => {
            if (e.touches.length < 2) {
                isPinching = false;
                lastTouchDistance = 0;
            }
        }, { passive: true });

        setupGanttScrollHandoff(ganttContainer);
    }
}

// シフト表の縦スクロールが端まで来たら、同じ指の動きのままページ側のスクロールへ引き継ぐ。
// ブラウザは1回のスワイプを最初に掴んだスクロール領域に固定するため、シフト表の中から
// スワイプを始めると、表が端に達してもページは動かない（指を離してやり直す必要がある）。
// スマホでは表が画面のほぼ全体を占めるので、表の上や下へ抜けにくくなる。
// ブラウザ自身がページを動かしている場合（表が最初から端にあった場合）は何もしない。
function setupGanttScrollHandoff(container) {
    let g = null;        // 進行中のスワイプ
    let glideRaf = 0;

    // dy > 0 は「下へスクロールしたい」（指は上へ動く）
    const containerAtEdge = (dy) => dy > 0
        ? container.scrollTop >= container.scrollHeight - container.clientHeight - 1
        : container.scrollTop <= 0;
    const pageHasRoom = (dy) => {
        const se = document.scrollingElement || document.documentElement;
        return dy > 0
            ? se.scrollHeight - window.innerHeight - window.scrollY > 1
            : window.scrollY > 0;
    };
    const scrollPage = (dy) => window.scrollBy({ top: dy, behavior: 'instant' });
    const stopGlide = () => {
        if (glideRaf) cancelAnimationFrame(glideRaf);
        glideRaf = 0;
    };

    // シフトバー上の touchstart は伝播を止めているので、キャプチャ段階で受ける
    const opts = { passive: true, capture: true };

    document.addEventListener('touchstart', stopGlide, opts);

    container.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) { g = null; return; }
        const t = e.touches[0];
        g = {
            startX: t.clientX, startY: t.clientY,
            lastY: t.clientY, lastT: e.timeStamp,
            // スワイプ開始時点で表が端にあったか（その向きならブラウザが最初からページを動かす）
            atTop: containerAtEdge(-1), atBottom: containerAtEdge(1),
            axis: null,       // 'x' | 'y'
            assist: false,    // true: 表がスワイプを掴んでいるので、端から先はこちらでページを動かす
            vel: 0            // px/ms
        };
    }, opts);

    container.addEventListener('touchmove', (e) => {
        if (!g) return;
        if (e.touches.length !== 1) { g = null; return; }
        const t = e.touches[0];
        if (!g.axis) {
            const dx = Math.abs(t.clientX - g.startX);
            const dyAbs = Math.abs(t.clientY - g.startY);
            if (dx < 8 && dyAbs < 8) return;
            g.axis = dyAbs > dx ? 'y' : 'x';
            const goingDown = g.startY > t.clientY;
            g.assist = g.axis === 'y' && !(goingDown ? g.atBottom : g.atTop);
        }
        const dy = g.lastY - t.clientY;
        const dt = e.timeStamp - g.lastT;
        g.lastY = t.clientY;
        g.lastT = e.timeStamp;
        if (!g.assist || !dy) return;

        if (!containerAtEdge(dy) || !pageHasRoom(dy)) {
            g.vel = 0;
            return;
        }

        scrollPage(dy);
        if (dt > 0) g.vel = 0.7 * (dy / dt) + 0.3 * g.vel;
    }, opts);

    const onEnd = (e) => {
        const cur = g;
        g = null;
        if (!cur || !cur.assist) return;
        if (e.type === 'touchcancel' || e.timeStamp - cur.lastT > 80) return;
        let v = cur.vel;
        if (Math.abs(v) < 0.3) return;
        // 指を離したあとの惰性
        let prev = performance.now();
        const step = (now) => {
            const dt = Math.min(now - prev, 32);
            prev = now;
            scrollPage(v * dt);
            v *= Math.pow(0.95, dt / 16);
            glideRaf = (Math.abs(v) > 0.05 && pageHasRoom(v)) ? requestAnimationFrame(step) : 0;
        };
        glideRaf = requestAnimationFrame(step);
    };
    container.addEventListener('touchend', onEnd, opts);
    container.addEventListener('touchcancel', onEnd, opts);
}

// ========================================
// PDF出力・印刷機能
// ========================================
// html2pdf（約800KB）は初期ロードに含めず、PDF出力の初回利用時に動的ロードする
let html2pdfLoadPromise = null;
function loadHtml2pdf() {
    if (window.html2pdf) return Promise.resolve();
    if (!html2pdfLoadPromise) {
        html2pdfLoadPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
            s.onload = resolve;
            s.onerror = () => {
                html2pdfLoadPromise = null;
                reject(new Error('html2pdf の読み込みに失敗しました'));
            };
            document.head.appendChild(s);
        });
    }
    return html2pdfLoadPromise;
}

function exportToPdf() {
    trackUsage('export_pdf', state.isAdmin ? '管理者' : '匿名');
    const element = document.querySelector('.app-container');
    if (!element) return;

    // PDF出力中のローディング表示
    const loadingOverlay = document.createElement('div');
    loadingOverlay.className = 'pdf-loading-overlay';
    loadingOverlay.innerHTML = `
        <div class="pdf-loading-content">
            <div class="pdf-loading-spinner"></div>
            <p>PDFを生成中...</p>
        </div>
    `;
    loadingOverlay.style.cssText = `
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.7);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 9999;
        color: white;
        font-size: 1.2rem;
    `;
    document.body.appendChild(loadingOverlay);

    // 印刷レイアウト（ブラウザ印刷と共用）を適用してから高さを測り、
    // A4 縦 1 ページに収まる描画幅を決める。html2pdf は描画した画像を紙幅にフィットさせて
    // 縦横比で改ページするので、描画幅を広げるほど相対的に縦が縮む
    // （html2canvas は CSS zoom を描けないのでこの方式）。行の高さは inline px なので画面幅に依らない
    // 失敗時はどこで落ちても画面を元に戻す（html2pdf の作業用オーバーレイが残ると画面全体が押せなくなる）
    const cleanup = () => {
        exitPrintLayout();
        loadingOverlay.remove();
    };
    const fail = (err) => {
        console.error('PDF生成エラー:', err);
        cleanup();
        const reason = err && err.message ? `\n（${err.message}）` : '';
        if (confirm(`PDFの生成に失敗しました。${reason}\n代わりにブラウザの印刷画面を開きますか？（印刷画面から「PDFとして保存」できます）`)) {
            printShiftTable();
        }
    };

    let renderWidth, canvasScale;
    try {
        enterPrintLayout();
        const { ganttH, otherH } = measurePrintHeights();
        const pdfInnerW = PRINT_GEO.pageW - PRINT_GEO.pdfMargin * 2;
        const pdfInnerH = PRINT_GEO.pageH - PRINT_GEO.pdfMargin * 2;
        const needW = Math.ceil((ganttH + otherH) / PRINT_GEO.safety * pdfInnerW / pdfInnerH);
        // 下限は html2pdf が素で使う紙幅（190mm ≒ 718px）。軽い週はこの幅で大きく、重い週だけ広げる
        renderWidth = Math.max(Math.ceil(pdfInnerW * PRINT_GEO.pxPerMm), needW);
        // iOS Safari はキャンバス面積に上限（約 1,677 万 px）があり超えると描画が失敗する。倍率側で収める
        const totalH = ganttH + otherH;
        canvasScale = Math.min(2, Math.max(1, Math.sqrt(16000000 / (renderWidth * totalH))));
    } catch (err) {
        fail(err);
        return;
    }

    // 期間情報を取得
    const periodText = document.getElementById('currentPeriod')?.textContent || 'シフト表';
    const fileName = `シフト表_${periodText.replace(/\s/g, '_')}.pdf`;

    // html2pdf のオプション
    const opt = {
        margin: [PRINT_GEO.pdfMargin, PRINT_GEO.pdfMargin, PRINT_GEO.pdfMargin, PRINT_GEO.pdfMargin],
        filename: fileName,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: {
            scale: canvasScale,
            useCORS: true,
            letterRendering: true,
            scrollX: 0,
            scrollY: 0
            // windowWidth は指定しない。実ウィンドウ幅と違えると、html2canvas の切り出し位置が
            // 差の半分だけずれて左端が欠ける（中央寄せコンテナの位置が元文書とクローンで変わるため）。
            // スマホ幅でもスマホ用 CSS は body.print-layout の !important 規則で上書きされる
        },
        jsPDF: {
            unit: 'mm',
            format: 'a4',
            orientation: 'portrait'
        },
        // 1 ページに収める前提なので改ページ処理は切る（avoid-all は行の前に余白を差し込んで空白を作る）
        pagebreak: { mode: [] }
    };

    // PDF生成（ライブラリ未ロードならここで取得）
    loadHtml2pdf().then(() => html2pdf().set(opt).from(element).toContainer().then(function () {
        // html2pdf は描画コンテナを紙幅（190mm ≒ 718px）で作る。上で決めた幅に広げて縦横比を A4 縦に収める
        this.prop.container.style.width = `${renderWidth}px`;
    }).save()).then(cleanup).catch(fail);
}

// ---- 印刷レイアウト（ブラウザ印刷・PDF出力で共用。CSS は body.print-layout 参照）----
// A4 縦。mm→px は CSS の 96dpi 換算。printMargin は styles.css の @page margin、
// pdfMargin は exportToPdf の html2pdf margin とそれぞれ一致させること
const PRINT_GEO = {
    pageW: 210,
    pageH: 297,
    printMargin: 8,
    pdfMargin: 10,
    pxPerMm: 96 / 25.4,
    safety: 0.97 // 丸め・罫線分の余裕
};

function enterPrintLayout() {
    document.body.classList.add('print-layout');
}

function exitPrintLayout() {
    document.body.classList.remove('print-layout');
    const gantt = document.querySelector('.gantt-container');
    if (gantt) gantt.style.removeProperty('--print-zoom');
    // html2pdf が途中で失敗すると、全画面の透明オーバーレイ（作業用）が残って何も押せなくなる
    document.querySelectorAll('.html2pdf__overlay').forEach(el => el.remove());
}

// 印刷レイアウト適用後の「ガント」と「ガント以外（ヘッダ＋期間表示）」の高さを測る。
// 行の高さは JS が inline で決めている（GANTT_GEO）ので、画面幅が違っても紙上の高さはほぼ同じになる
function measurePrintHeights() {
    const gantt = document.querySelector('.gantt-container');
    const header = document.querySelector('.header');
    const nav = document.getElementById('dateNavTop');
    const outer = el => el ? el.getBoundingClientRect().height + (parseFloat(getComputedStyle(el).marginBottom) || 0) : 0;
    return { ganttH: gantt ? gantt.scrollHeight : 0, otherH: outer(header) + outer(nav) };
}

// ブラウザ印刷：1 週間分が A4 縦 1 ページに収まらない週だけ CSS zoom で縮める
function fitGanttForPrint() {
    const gantt = document.querySelector('.gantt-container');
    if (!gantt) return;
    gantt.style.removeProperty('--print-zoom'); // 前回の倍率を引きずらずに素の高さを測る
    const { ganttH, otherH } = measurePrintHeights();
    if (!ganttH) return;
    const availH = (PRINT_GEO.pageH - PRINT_GEO.printMargin * 2) * PRINT_GEO.pxPerMm - otherH;
    const zoom = Math.min(1, (availH * PRINT_GEO.safety) / ganttH);
    gantt.style.setProperty('--print-zoom', zoom.toFixed(3));
}

function printShiftTable() {
    trackUsage('print_shift', state.isAdmin ? '管理者' : '匿名');
    // beforeprint が来ないブラウザ（iOS Safari 等）でも効くよう、ここで同期的に適用してから印刷する。
    // beforeprint が来る環境では fitGanttForPrint が二度走るが結果は同じ
    enterPrintLayout();
    fitGanttForPrint();
    // 元に戻すのは afterprint。それが来ない環境向けに、次のタップ/クリックでも戻す
    const restoreOnce = () => {
        exitPrintLayout();
        document.removeEventListener('pointerdown', restoreOnce, true);
    };
    setTimeout(() => document.addEventListener('pointerdown', restoreOnce, true), 0);
    window.print();
}

function initPdfExport() {
    const exportBtn = document.getElementById('exportPdfBtn');
    const printBtn = document.getElementById('printBtn');

    if (exportBtn) {
        exportBtn.onclick = exportToPdf;
    }

    if (printBtn) {
        printBtn.onclick = printShiftTable;
    }

    window.addEventListener('beforeprint', () => {
        enterPrintLayout();
        fitGanttForPrint();
    });
    window.addEventListener('afterprint', exitPrintLayout);
}

// ========================================
// 単日上書き（この日のみ変更）機能
// ========================================
function openShiftOverrideModal(shift) {
    let fixedShiftId, dateStr;
    if (shift.isFixed) {
        // 固定シフトのIDを取得
        fixedShiftId = shift.id.split('-')[1];
        // 夜勤明けの継続バーから開いた場合はシフト起点日（前日）を対象にする
        dateStr = resolveShiftOriginDate(shift);
    } else {
        // 「前日から開始」で作られた通常シフト（継続バー含む）から開いた場合は、結び付いた上書きを対象にする
        const orig = state.shifts.find(x => x.id === String(shift.id).replace(/^on-/, ''));
        const linkedOverride = findPrevDayMoveOverride(orig);
        if (!linkedOverride) return;
        fixedShiftId = linkedOverride.fixedShiftId;
        dateStr = linkedOverride.date;
    }

    // 元の固定シフトを取得
    const fixedShift = state.fixedShifts.find(f => f.id === fixedShiftId);
    if (!fixedShift) return;

    // 既存の上書きがあるか確認
    const existingOverride = state.shiftOverrides.find(o =>
        o.fixedShiftId === fixedShiftId && o.date === dateStr
    );

    // 「前日から開始」になっている場合は、前日に置いた通常シフトの時間を今の値として出す
    const currentPrevDay = isPrevDayMoveActive(existingOverride);
    const movedShift = currentPrevDay ? state.shifts.find(x => x.id === existingOverride.movedShiftId) : null;
    const src = movedShift || existingOverride || fixedShift;

    const currentStartHour = src.startHour;
    const currentEndHour = src.endHour;
    const currentOvernight = src.overnight || false;
    const currentIsDayOff = existingOverride ? ((existingOverride.isDayOff || false) && !currentPrevDay) : false;

    const prevDateObj = new Date(dateStr);
    prevDateObj.setDate(prevDateObj.getDate() - 1);
    const prevDateStr = formatDate(prevDateObj);

    // モーダル作成
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay category-modal-overlay active';
    overlay.id = 'overrideModalOverlay';

    const hourOptions = Array.from({ length: 96 }, (_, i) => {
        const v = i * 0.25;
        return `<option value="${v}" ${v === currentStartHour ? 'selected' : ''}>${formatTime(v)}</option>`;
    }).join('');

    const hourOptionsEnd = Array.from({ length: 96 }, (_, i) => {
        const v = i * 0.25;
        return `<option value="${v}" ${v === currentEndHour ? 'selected' : ''}>${formatTime(v)}</option>`;
    }).join('');

    overlay.innerHTML = `
        <div class="modal category-modal" style="max-width: 400px;">
            <div class="modal-header">
                <h2 class="modal-title">📝 この日のみ変更</h2>
                <button class="modal-close" onclick="closeOverrideModal()">×</button>
            </div>
            <div class="modal-body">
                <div class="override-info" style="background: var(--bg-tertiary); padding: 12px; border-radius: 8px; margin-bottom: 16px;">
                    <p style="margin: 0 0 8px 0; font-weight: 600;">📅 ${dateStr} のみの変更</p>
                    <p style="margin: 0; font-size: 0.85rem; color: var(--text-secondary);">
                        元の固定シフト: ${fixedShift.name} ${formatTime(fixedShift.startHour)}〜${formatTime(fixedShift.endHour)}
                    </p>
                </div>

                <div class="form-group checkbox-group">
                    <label class="checkbox-label">
                        <input type="checkbox" id="overrideDayOff" ${currentIsDayOff ? 'checked' : ''} onchange="toggleOverrideDayOff()">
                        <span>🏖️ この日を休日にする</span>
                    </label>
                </div>

                <div id="overrideTimeFields" style="${currentIsDayOff ? 'display:none;' : ''}">
                    <div class="form-group checkbox-group">
                        <label class="checkbox-label">
                            <input type="checkbox" id="overridePrevDay" data-date="${dateStr}" data-prev-date="${prevDateStr}" ${currentPrevDay ? 'checked' : ''} onchange="toggleOverridePrevDay()">
                            <span>⏪ 前日（${formatOverrideMD(prevDateStr)}）から開始する</span>
                        </label>
                    </div>

                    <div class="form-group">
                        <label id="overrideStartLabel">開始時刻</label>
                        <select id="overrideStartHour" class="form-control" onchange="updateOverridePrevDayHint()">
                            ${hourOptions}
                        </select>
                    </div>

                    <div class="form-group">
                        <label>終了時刻</label>
                        <select id="overrideEndHour" class="form-control" onchange="updateOverridePrevDayHint()">
                            ${hourOptionsEnd}
                        </select>
                    </div>

                    <p id="overridePrevDayHint" style="display:none; margin: 0 0 12px 0; font-size: 0.85rem; color: var(--text-secondary);"></p>

                    <div class="form-group checkbox-group">
                        <label class="checkbox-label">
                            <input type="checkbox" id="overrideOvernight" data-before="${(currentPrevDay ? (fixedShift.overnight || false) : currentOvernight) ? '1' : ''}" ${currentOvernight ? 'checked' : ''}>
                            <span>🌙 夜勤（翌日に跨ぐ）</span>
                        </label>
                    </div>
                </div>

                ${existingOverride ? `
                <div class="form-group" style="margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border-color);">
                    <button type="button" class="btn btn-outline-danger btn-sm" onclick="deleteOverrideAndClose('${existingOverride.id}')" style="width: 100%;">
                        🗑️ 単日変更を削除（元のシフトに戻す）
                    </button>
                </div>
                ` : ''}
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" onclick="closeOverrideModal()">キャンセル</button>
                <button type="button" class="btn btn-primary" onclick="saveShiftOverride('${fixedShiftId}', '${dateStr}', ${existingOverride ? `'${existingOverride.id}'` : 'null'})">
                    ${existingOverride ? '更新' : '変更を保存'}
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
    if (currentPrevDay) applyOverridePrevDayUI(true);
}

// 'YYYY-MM-DD' → 'M/D'
function formatOverrideMD(dateStr) {
    const p = dateStr.split('-');
    return `${parseInt(p[1], 10)}/${parseInt(p[2], 10)}`;
}

function toggleOverrideDayOff() {
    const isDayOff = document.getElementById('overrideDayOff').checked;
    const timeFields = document.getElementById('overrideTimeFields');
    if (timeFields) {
        timeFields.style.display = isDayOff ? 'none' : '';
    }
}

// 「前日から開始する」の切り替え。入れている間は必ず日をまたぐので夜勤チェックを固定する
function toggleOverridePrevDay() {
    const on = document.getElementById('overridePrevDay').checked;
    const overnight = document.getElementById('overrideOvernight');
    if (on) overnight.dataset.before = overnight.checked ? '1' : '';
    applyOverridePrevDayUI(on);
}

function applyOverridePrevDayUI(on) {
    const prevDay = document.getElementById('overridePrevDay');
    const overnight = document.getElementById('overrideOvernight');
    const label = document.getElementById('overrideStartLabel');
    if (on) {
        overnight.checked = true;
        overnight.disabled = true;
        label.textContent = `開始時刻（前日 ${formatOverrideMD(prevDay.dataset.prevDate)}）`;
    } else {
        overnight.disabled = false;
        overnight.checked = overnight.dataset.before === '1';
        label.textContent = '開始時刻';
    }
    updateOverridePrevDayHint();
}

// 「12/1 22:00 〜 12/2 8:00」の案内を出す（前日から開始の時だけ）
function updateOverridePrevDayHint() {
    const prevDay = document.getElementById('overridePrevDay');
    const hint = document.getElementById('overridePrevDayHint');
    if (!prevDay || !hint) return;
    if (!prevDay.checked) { hint.style.display = 'none'; return; }
    const startHour = parseFloat(document.getElementById('overrideStartHour').value);
    const endHour = parseFloat(document.getElementById('overrideEndHour').value);
    hint.style.display = '';
    if (startHour <= endHour) {
        hint.style.color = 'var(--danger, #e53935)';
        hint.textContent = '⚠️ 前日から開始する時は、開始時刻を終了時刻より遅い時刻にしてください（例: 22:00〜8:00）';
    } else {
        hint.style.color = 'var(--text-secondary)';
        hint.textContent = `🕒 ${formatOverrideMD(prevDay.dataset.prevDate)} ${formatTime(startHour)} 〜 ${formatOverrideMD(prevDay.dataset.date)} ${formatTime(endHour)}`;
    }
}

function closeOverrideModal() {
    const overlay = document.getElementById('overrideModalOverlay');
    if (overlay) {
        overlay.remove();
    }
}

function saveShiftOverride(fixedShiftId, dateStr, existingOverrideId) {
    const isDayOff = document.getElementById('overrideDayOff').checked;
    const startHour = parseFloat(document.getElementById('overrideStartHour').value);
    const endHour = parseFloat(document.getElementById('overrideEndHour').value);
    const startsPrevDay = !isDayOff && document.getElementById('overridePrevDay').checked;
    const overnight = startsPrevDay ? true : document.getElementById('overrideOvernight').checked;

    const existing = existingOverrideId ? state.shiftOverrides.find(o => o.id === existingOverrideId) : null;
    // 以前の「前日から開始」で前日に置いた通常シフト（あれば）
    const linked = (existing && existing.movedShiftId) ? state.shifts.find(x => x.id === existing.movedShiftId) : null;

    if (startsPrevDay) {
        // 前日から開始: 元の日の固定シフトは止め、前日に通常の夜勤シフトを置く
        const fixedShift = state.fixedShifts.find(f => f.id === fixedShiftId);
        if (!fixedShift) return;
        if (startHour <= endHour) {
            alert('前日から開始する時は、開始時刻を終了時刻より遅い時刻にしてください。\n（例: 22:00〜8:00）');
            return;
        }
        const prevDateObj = new Date(dateStr);
        prevDateObj.setDate(prevDateObj.getDate() - 1);
        const prevDateStr = formatDate(prevDateObj);

        const overrideId = existingOverrideId || Date.now().toString();
        const shiftData = { date: prevDateStr, name: fixedShift.name, color: fixedShift.color, startHour, endHour, overnight: true };
        let movedShiftId;
        if (linked) {
            movedShiftId = linked.id;
            updateShift(linked.id, shiftData);
        } else {
            // 業務内容は開始日が1日前にずれるので時刻を24時間後ろへ送る（翌12時＝36を超える分は引き継がない）
            const tasks = (fixedShift.tasks || [])
                .filter(t => t.endHour + 24 <= 36)
                .map(t => ({ ...t, startHour: t.startHour + 24, endHour: t.endHour + 24 }));
            if (tasks.length) shiftData.tasks = tasks;
            movedShiftId = addShift({ ...shiftData, movedFromOverrideId: overrideId });
        }
        const overrideData = { fixedShiftId, date: dateStr, startHour, endHour, overnight: true, isDayOff: true, startsPrevDay: true, movedShiftId };
        if (existingOverrideId) {
            updateShiftOverride(existingOverrideId, overrideData);
        } else {
            addShiftOverride({ id: overrideId, ...overrideData });
        }
    } else {
        const overrideData = { fixedShiftId, date: dateStr, startHour, endHour, overnight, isDayOff, startsPrevDay: false, movedShiftId: null };
        if (existingOverrideId) {
            updateShiftOverride(existingOverrideId, overrideData);
        } else {
            addShiftOverride(overrideData);
        }
        // 「前日から開始」をやめた時は、前日に置いた通常シフトを消す（上書きの結び付きは上で外してある）
        if (linked) deleteShift(linked.id);
    }

    closeOverrideModal();
    render();
}

function deleteOverrideAndClose(overrideId) {
    if (confirm('単日変更を削除しますか？\n元の固定シフトの時間に戻ります。')) {
        const override = state.shiftOverrides.find(o => o.id === overrideId);
        const linkedId = override && override.movedShiftId;
        deleteShiftOverride(overrideId);
        // 「前日から開始」で前日に置いた通常シフトも一緒に消す
        if (linkedId && state.shifts.some(x => x.id === linkedId)) deleteShift(linkedId);
        closeOverrideModal();
        render();
    }
}

// ========================================
// ポップオーバーイベントリスナー
// ========================================
function initPopoverEvents() {
    const popover = document.getElementById('shiftPopover');
    const closeBtn = document.getElementById('popoverClose');
    const editBtn = document.getElementById('popoverEditBtn');
    const deleteBtn = document.getElementById('popoverDeleteBtn');

    // 閉じるボタン
    if (closeBtn) {
        closeBtn.onclick = closeShiftPopover;
        closeBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeShiftPopover();
        }, { passive: false });
    }

    // 編集ボタン
    const handleEdit = () => {
        if (state.currentPopoverShift) {
            const shift = state.currentPopoverShift;
            closeShiftPopover();
            // 少し遅延を入れてポップオーバーが閉じてから開く
            setTimeout(() => {
                openEditShiftModal(shift);
            }, 100);
        }
    };

    if (editBtn) {
        editBtn.onclick = handleEdit;
        editBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleEdit();
        }, { passive: false });
    }

    // 削除ボタン
    const handleDelete = () => {
        if (state.currentPopoverShift) {
            const s = state.currentPopoverShift;
            closeShiftPopover();
            // 少し遅延を入れてから確認ダイアログを表示
            setTimeout(() => {
                if (confirm('このシフトを削除しますか？')) {
                    if (s.isFixed) {
                        // 固定シフトの場合
                        const parts = s.id.split('-');
                        deleteFixedShift(parts[1]);
                    } else if (s.isOvernightContinuation && s.id.startsWith('on-')) {
                        // 夜勤継続シフトの場合、元のシフトを削除
                        const originalId = s.id.replace('on-', '');
                        deleteShift(originalId);
                    } else {
                        // 通常シフトの場合
                        deleteShift(s.id);
                    }
                }
            }, 100);
        }
    };

    if (deleteBtn) {
        deleteBtn.onclick = handleDelete;
        deleteBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleDelete();
        }, { passive: false });
    }

    // 業務内容ボタン
    const taskBtn = document.getElementById('popoverTaskBtn');
    const handleTask = () => {
        if (state.currentPopoverShift) {
            const shift = state.currentPopoverShift;
            closeShiftPopover();
            setTimeout(() => {
                openTaskModal(shift);
            }, 100);
        }
    };
    if (taskBtn) {
        taskBtn.onclick = handleTask;
        taskBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleTask();
        }, { passive: false });
    }

    // 休みボタン
    const dayOffBtn = document.getElementById('popoverDayOffBtn');
    const handleDayOff = () => {
        if (state.currentPopoverShift) {
            const s = state.currentPopoverShift;
            closeShiftPopover();
            setTimeout(() => {
                if (confirm('このシフトを休みにしますか？\nシフトが削除され、休日バーが表示されます。')) {
                    // シフトの担当者名と日付を取得
                    let name, date;
                    if (s.isFixed) {
                        const parts = s.id.split('-');
                        const originalId = parts[1];
                        const fixed = state.fixedShifts.find(f => f.id === originalId);
                        if (fixed) {
                            name = fixed.name;
                            date = resolveShiftOriginDate(s);
                        }
                    } else if (s.isOvernightContinuation && s.id.startsWith('on-')) {
                        const originalId = s.id.replace('on-', '');
                        const original = state.shifts.find(x => x.id === originalId);
                        if (original) {
                            name = original.name;
                            date = original.date;
                        }
                    } else {
                        name = s.name;
                        date = s.date;
                    }

                    if (name && date) {
                        // シフトの時間情報も取得
                        let startHour, endHour, overnight;
                        if (s.isFixed) {
                            const parts = s.id.split('-');
                            const originalId = parts[1];
                            const fixed = state.fixedShifts.find(f => f.id === originalId);
                            if (fixed) {
                                startHour = fixed.startHour;
                                endHour = fixed.endHour;
                                overnight = fixed.overnight || false;
                            }
                        } else if (s.isOvernightContinuation && s.id.startsWith('on-')) {
                            const originalId = s.id.replace('on-', '');
                            const original = state.shifts.find(x => x.id === originalId);
                            if (original) {
                                startHour = original.startHour;
                                endHour = original.endHour;
                                overnight = original.overnight || false;
                            }
                        } else {
                            startHour = s.startHour;
                            endHour = s.endHour;
                            overnight = s.overnight || false;
                        }

                        // 削除対象のシフトを特定（取り消し時の復元用にバックアップ）
                        let deleteTargetId = null;
                        if (s.isFixed) {
                            // 固定シフトの場合は削除しない（休日バーだけ表示）
                        } else if (s.isOvernightContinuation && s.id.startsWith('on-')) {
                            deleteTargetId = s.id.replace('on-', '');
                        } else {
                            deleteTargetId = s.id;
                        }
                        const deletedShifts = deleteTargetId
                            ? state.shifts.filter(x => x.id === deleteTargetId).map(x => ({ ...x }))
                            : [];

                        // 承認済みの休日リクエストを直接追加（管理者による即時承認）
                        const holidayRequest = {
                            id: Date.now().toString(),
                            name: name,
                            startDate: date,
                            endDate: date,
                            startHour: startHour,
                            endHour: endHour,
                            overnight: overnight,
                            reason: '突発的な休み',
                            swapRequested: false,
                            swapPartner: null,
                            status: 'approved',
                            createdAt: new Date().toISOString(),
                            approvedAt: new Date().toISOString(),
                            processedBy: '管理者（即時承認）',
                            deletedShifts: deletedShifts
                        };
                        state.holidayRequests.push(holidayRequest);
                        saveToFirebase('holidayRequests', state.holidayRequests);

                        // シフトを削除
                        if (deleteTargetId) {
                            deleteShift(deleteTargetId);
                        }

                        showToast('休みに変更しました。');
                        render();
                    }
                }
            }, 100);
        }
    };


    if (dayOffBtn) {
        dayOffBtn.onclick = handleDayOff;
        dayOffBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleDayOff();
        }, { passive: false });
    }

    // 有給ボタン（管理者のみ）
    const paidLeaveBtn = document.getElementById('popoverPaidLeaveBtn');
    const handlePaidLeave = () => {
        if (!state.isAdmin) return;
        if (!state.currentPopoverShift) return;

        const s = state.currentPopoverShift;
        closeShiftPopover();
        setTimeout(() => {
            if (!confirm('このシフトを有給にしますか？\nシフトが削除され、有給バーが表示されます。')) return;

            // シフトの担当者名・日付・時刻を取得
            let name, date, startHour, endHour, overnight, isFixed = false, fixedShiftId = null;
            if (s.isFixed) {
                const parts = s.id.split('-');
                const originalId = parts[1];
                const fixed = state.fixedShifts.find(f => f.id === originalId);
                if (fixed) {
                    name = fixed.name;
                    date = resolveShiftOriginDate(s);
                    startHour = fixed.startHour;
                    endHour = fixed.endHour;
                    overnight = fixed.overnight || false;
                    isFixed = true;
                    fixedShiftId = fixed.id;
                }
            } else if (s.isOvernightContinuation && s.id.startsWith('on-')) {
                const originalId = s.id.replace('on-', '');
                const original = state.shifts.find(x => x.id === originalId);
                if (original) {
                    name = original.name;
                    date = original.date;
                    startHour = original.startHour;
                    endHour = original.endHour;
                    overnight = original.overnight || false;
                }
            } else {
                name = s.name;
                date = s.date;
                startHour = s.startHour;
                endHour = s.endHour;
                overnight = s.overnight || false;
            }

            if (!name || !date) {
                alert('シフト情報の取得に失敗しました。');
                return;
            }

            // pendingで有給申請を作成し、既存の承認処理で即承認
            // → シフト削除/上書き/バックアップが全て自動で揃う
            const selectedShift = {
                date: date,
                startHour: startHour,
                endHour: endHour,
                overnight: overnight
            };
            if (isFixed) {
                selectedShift.isFixed = true;
                selectedShift.fixedShiftId = fixedShiftId;
            }

            const leaveRequest = {
                id: Date.now().toString(),
                name: name,
                startDate: date,
                endDate: date,
                selectedShifts: [selectedShift],
                reason: '有給休暇（管理者即時承認）',
                status: 'pending',
                createdAt: new Date().toISOString()
            };
            state.leaveRequests.push(leaveRequest);
            // approveRequest が再度 saveToFirebase('leaveRequests', ...) を実行するので
            // ここでの保存は省略可能（次行でまとめて保存される）

            approveRequest('leave', leaveRequest.id);
            showToast('有給に変更しました。');
        }, 100);
    };

    if (paidLeaveBtn) {
        paidLeaveBtn.onclick = handlePaidLeave;
        paidLeaveBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handlePaidLeave();
        }, { passive: false });
    }

    // 午前半休ボタン
    const morningHalfDayBtn = document.getElementById('popoverMorningHalfDayBtn');
    const handleMorningHalfDay = () => {
        if (state.currentPopoverShift) {
            const s = state.currentPopoverShift;
            closeShiftPopover();
            setTimeout(() => {
                if (confirm('このシフトを午前半休にしますか？\n午前中（〜12:00）が休みになります。')) {
                    createHalfDayOff(s, 'morning');
                }
            }, 100);
        }
    };

    if (morningHalfDayBtn) {
        morningHalfDayBtn.onclick = handleMorningHalfDay;
        morningHalfDayBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleMorningHalfDay();
        }, { passive: false });
    }

    // 午後半休ボタン
    const afternoonHalfDayBtn = document.getElementById('popoverAfternoonHalfDayBtn');
    const handleAfternoonHalfDay = () => {
        if (state.currentPopoverShift) {
            const s = state.currentPopoverShift;
            closeShiftPopover();
            setTimeout(() => {
                if (confirm('このシフトを午後半休にしますか？\n午後（12:00〜）が休みになります。')) {
                    createHalfDayOff(s, 'afternoon');
                }
            }, 100);
        }
    };

    if (afternoonHalfDayBtn) {
        afternoonHalfDayBtn.onclick = handleAfternoonHalfDay;
        afternoonHalfDayBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleAfternoonHalfDay();
        }, { passive: false });
    }

    // 「この日のみ変更」ボタン
    const overrideBtn = document.getElementById('popoverOverrideBtn');
    const handleOverride = () => {
        const cur = state.currentPopoverShift;
        // 固定シフト、または「前日から開始」で作られた通常シフト（継続バー含む）から開ける
        const curOrig = (cur && !cur.isFixed) ? state.shifts.find(x => x.id === String(cur.id).replace(/^on-/, '')) : null;
        if (cur && (cur.isFixed || findPrevDayMoveOverride(curOrig))) {
            const s = cur;
            closeShiftPopover();
            setTimeout(() => {
                openShiftOverrideModal(s);
            }, 100);
        }
    };

    if (overrideBtn) {
        overrideBtn.onclick = handleOverride;
        overrideBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleOverride();
        }, { passive: false });
    }

    // 外側クリック/タッチで閉じる
    const handleOutsideInteraction = (e) => {
        if (popover && popover.classList.contains('active')) {
            // タッチイベントの場合は位置から要素を取得
            let targetElement = e.target;
            if (e.type === 'touchend' && e.changedTouches && e.changedTouches[0]) {
                const touch = e.changedTouches[0];
                targetElement = document.elementFromPoint(touch.clientX, touch.clientY);
            }

            if (targetElement && !popover.contains(targetElement) && !targetElement.closest('.shift-bar')) {
                closeShiftPopover();
            }
        }
    };

    document.addEventListener('click', handleOutsideInteraction);
    document.addEventListener('touchend', handleOutsideInteraction, { passive: true });


    // Escapeキーで閉じる
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && popover && popover.classList.contains('active')) {
            closeShiftPopover();
        }
    });
}

// 初期化
function init() {
    // アプリ閲覧の記録は onAuthStateChanged（承認済み分岐）で行う
    initTimeSelects();
    initEventListeners();
    initZoomControls();
    initPdfExport();
    initPopoverEvents();
    initEventModal();
    initAdvisorGroupToggle(); // グループトグルを初期化
    initReportsGroupToggle(); // レポートグループのトグルを初期化
    initTrendReportToggle(); // コンビニ3社 新商品ヒット予測レポートのトグルを初期化
    initNewProductToggle(); // 週次インテリジェンス（マクロ環境）のトグルを初期化
    initProductResearchToggle(); // 新規商品調査レポートのトグルを初期化
    initSalesPhotoToggle(); // 販売記録アルバムのトグルを初期化
    // データ購読・描画・天気取得は認証確定後（onAuthStateChanged の承認済み分岐）に行う。
    // 認証前の購読はルールで拒否されるだけで、描画開始を遅らせる
    startNowLineTimer();

    // ウィンドウリサイズ時にシフトバーを再描画
    // スマホではURLバーの出入りだけで resize が起きる（高さだけ変わる）。
    // 幅が変わらない限りレイアウトは同じなので、その場合は描き直さない
    let resizeTimeout;
    let lastResizeWidth = window.innerWidth;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
            if (window.innerWidth === lastResizeWidth) return;
            lastResizeWidth = window.innerWidth;
            render();
            applyZoom();
        }, 100);
    });
}

// ========================================
// イベント（店舗スケジュール）関連の関数
// ========================================

// イベントタイプとアイコンのマッピング
function getEventTypeIcons() {
    return {
        sale: '🏷️',
        notice: '📢',
        training: '📚',
        inventory: '📦',
        delivery: '🚚',
        other: '📌'
    };
}

// イベントタイプ名を取得
function getEventTypeName(type) {
    const names = {
        sale: 'セール',
        notice: '連絡事項',
        training: '研修',
        inventory: '棚卸',
        delivery: '特発納品',
        other: 'その他'
    };
    return names[type] || 'その他';
}

// イベント追加
function addDailyEvent(data) {
    const event = {
        id: Date.now().toString(),
        createdAt: new Date().toISOString(),
        ...data
    };
    state.dailyEvents.push(event);
    saveToFirebase('dailyEvents', state.dailyEvents);
    trackUsage('add_daily_event', '管理者');
}

// イベント更新
function updateDailyEvent(id, data) {
    const index = state.dailyEvents.findIndex(e => e.id === id);
    if (index >= 0) {
        state.dailyEvents[index] = { ...state.dailyEvents[index], ...data };
        saveToFirebase('dailyEvents', state.dailyEvents);
        trackUsage('edit_daily_event', '管理者');
    }
}

// イベント削除
function deleteDailyEvent(id) {
    state.dailyEvents = state.dailyEvents.filter(e => e.id !== id);
    saveToFirebase('dailyEvents', state.dailyEvents);
}

// イベント詳細ポップオーバーを表示
function showEventPopover(dateStr, event) {
    const popover = document.getElementById('eventPopover');
    const body = document.getElementById('eventPopoverBody');

    // 期間内にある日付を含むイベントを取得
    const dayEvents = state.dailyEvents.filter(e => {
        const startDate = e.startDate || e.date; // 後方互換性
        const endDate = e.endDate || e.date;
        return dateStr >= startDate && dateStr <= endDate;
    });
    if (dayEvents.length === 0) return;

    // 日付を表示用にフォーマット
    const dateObj = new Date(dateStr);
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    const dateDisplay = `${dateObj.getMonth() + 1}月${dateObj.getDate()}日（${dayNames[dateObj.getDay()]}）`;

    document.getElementById('eventPopoverTitle').textContent = `📅 ${dateDisplay}`;

    const icons = getEventTypeIcons();

    // イベント一覧を生成
    let html = '';
    dayEvents.forEach(e => {
        const icon = icons[e.type] || icons.other;
        html += `
            <div class="event-list-item">
                <div class="event-item-header">
                    <span class="event-item-icon">${icon}</span>
                    <span class="event-item-title">${e.title}</span>
                </div>
                ${e.description ? `<div class="event-item-description">${e.description.replace(/\n/g, '<br>')}</div>` : ''}
                ${state.isAdmin ? `
                <div class="event-item-actions">
                    <button class="btn btn-sm btn-secondary" onclick="openEditEventModal('${e.id}')">✏️ 編集</button>
                    <button class="btn btn-sm btn-danger" onclick="confirmDeleteEvent('${e.id}')">🗑️ 削除</button>
                </div>` : ''}
            </div>
        `;
    });

    body.innerHTML = html;

    // ポップオーバーの位置を計算
    const popoverWidth = 320;
    const popoverHeight = 250;
    let left, top;

    if (event.target) {
        const rect = event.target.getBoundingClientRect();
        left = rect.right + 10;
        top = rect.top;

        // 右にはみ出す場合は左に配置
        if (left + popoverWidth > window.innerWidth - 10) {
            left = rect.left - popoverWidth - 10;
        }
    } else if (event.clientX !== undefined) {
        left = event.clientX;
        top = event.clientY;
    } else {
        left = (window.innerWidth - popoverWidth) / 2;
        top = (window.innerHeight - popoverHeight) / 2;
    }

    // はみ出し調整
    if (left < 10) left = 10;
    if (left + popoverWidth > window.innerWidth - 10) {
        left = window.innerWidth - popoverWidth - 10;
    }
    if (top < 10) top = 10;
    if (top + popoverHeight > window.innerHeight - 10) {
        top = window.innerHeight - popoverHeight - 10;
    }

    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
    popover.classList.add('show');
}

// イベントポップオーバーを閉じる
function closeEventPopover() {
    const popover = document.getElementById('eventPopover');
    popover.classList.remove('show');
}

// イベント削除確認
function confirmDeleteEvent(id) {
    const event = state.dailyEvents.find(e => e.id === id);
    if (event && confirm(`「${event.title}」を削除しますか？`)) {
        trackUsage('delete_daily_event', '管理者');
        deleteDailyEvent(id);
        closeEventPopover();
        render();
        if (state.isAdmin) renderAdminPanel();
    }
}

// イベント追加モーダルを開く
function openEventModal(date = null) {
    const overlay = document.getElementById('eventModalOverlay');
    const today = formatDate(new Date());
    document.getElementById('eventModalTitle').textContent = '📅 イベント追加';
    document.getElementById('editEventId').value = '';
    document.getElementById('eventStartDate').value = date || today;
    document.getElementById('eventEndDate').value = date || today;
    document.getElementById('eventType').value = 'notice';
    document.getElementById('eventTitle').value = '';
    document.getElementById('eventDescription').value = '';
    document.getElementById('eventSubmitBtn').textContent = '追加';
    overlay.classList.add('active');
}

// イベント編集モーダルを開く
function openEditEventModal(id) {
    closeEventPopover();
    const event = state.dailyEvents.find(e => e.id === id);
    if (!event) return;

    const overlay = document.getElementById('eventModalOverlay');
    document.getElementById('eventModalTitle').textContent = '📅 イベント編集';
    document.getElementById('editEventId').value = id;
    // 後方互換性: 旧データはdateのみの場合
    document.getElementById('eventStartDate').value = event.startDate || event.date;
    document.getElementById('eventEndDate').value = event.endDate || event.date;
    document.getElementById('eventType').value = event.type;
    document.getElementById('eventTitle').value = event.title;
    document.getElementById('eventDescription').value = event.description || '';
    document.getElementById('eventSubmitBtn').textContent = '保存';
    overlay.classList.add('active');
}

// イベントモーダルを閉じる
function closeEventModal() {
    document.getElementById('eventModalOverlay').classList.remove('active');
}

// イベントモーダルの初期化
function initEventModal() {
    const overlay = document.getElementById('eventModalOverlay');
    const closeBtn = document.getElementById('eventModalClose');
    const cancelBtn = document.getElementById('eventCancelBtn');
    const form = document.getElementById('eventForm');

    if (closeBtn) closeBtn.addEventListener('click', closeEventModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeEventModal);
    if (overlay) overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeEventModal();
    });

    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const id = document.getElementById('editEventId').value;
            const data = {
                startDate: document.getElementById('eventStartDate').value,
                endDate: document.getElementById('eventEndDate').value,
                type: document.getElementById('eventType').value,
                title: document.getElementById('eventTitle').value,
                description: document.getElementById('eventDescription').value
            };

            if (id) {
                updateDailyEvent(id, data);
            } else {
                addDailyEvent(data);
            }

            closeEventModal();
            render();
            if (state.isAdmin) renderAdminPanel();
        });
    }

    // イベントポップオーバーの閉じるボタン
    const popoverClose = document.getElementById('eventPopoverClose');
    if (popoverClose) {
        popoverClose.addEventListener('click', closeEventPopover);
    }

    // ポップオーバー外クリックで閉じる
    document.addEventListener('click', (e) => {
        const popover = document.getElementById('eventPopover');
        if (popover && popover.classList.contains('show')) {
            if (!popover.contains(e.target) && !e.target.closest('.event-icon')) {
                closeEventPopover();
            }
        }
    });
}

document.addEventListener('DOMContentLoaded', init);

// ========================================
// 日本の祝日関連の関数
// ========================================

// 固定祝日表（描画のたびに再生成しないようモジュールスコープの定数にする）
const FIXED_HOLIDAYS = {
    '1/1': '元日',
    '2/11': '建国記念の日',
    '2/23': '天皇誕生日',
    '4/29': '昭和の日',
    '5/3': '憲法記念日',
    '5/4': 'みどりの日',
    '5/5': 'こどもの日',
    '8/11': '山の日',
    '11/3': '文化の日',
    '11/23': '勤労感謝の日'
};

// 日本の祝日を取得（祝日そのものは getHolidayName、振替休日と国民の休日はここで判定）
function getJapaneseHoliday(date) {
    const d = new Date(date);

    const name = getHolidayName(d);
    if (name) return name;

    // 振替休日: 祝日が日曜に当たると、その後の最初の「祝日でない日」が休みになる。
    // 前日へさかのぼり、祝日が途切れずに日曜の祝日まで届けば振替休日（例: 5/3が日曜の年の5/6）
    const prev = new Date(d);
    for (;;) {
        prev.setDate(prev.getDate() - 1);
        if (!getHolidayName(prev)) break;
        if (prev.getDay() === 0) return '振替休日';
    }

    // 国民の休日: 前日と翌日がともに祝日の平日（例: 敬老の日と秋分の日に挟まれた日）
    if (d.getDay() !== 0) {
        const before = new Date(d);
        before.setDate(before.getDate() - 1);
        const after = new Date(d);
        after.setDate(after.getDate() + 1);
        if (getHolidayName(before) && getHolidayName(after)) return '国民の休日';
    }

    return null;
}

// 祝日名を取得（振替休日判定用のヘルパー）
function getHolidayName(date) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const day = d.getDate();
    const dateStr = `${month}/${day}`;

    if (FIXED_HOLIDAYS[dateStr]) return FIXED_HOLIDAYS[dateStr];
    
    // ハッピーマンデー
    const dayOfWeek = d.getDay();
    if (dayOfWeek === 1) {
        const weekNum = Math.ceil(day / 7);
        if (month === 1 && weekNum === 2) return '成人の日';
        if (month === 7 && weekNum === 3) return '海の日';
        if (month === 9 && weekNum === 3) return '敬老の日';
        if (month === 10 && weekNum === 2) return 'スポーツの日';
    }
    
    // 春分・秋分
    if (month === 3 && day === calcVernalEquinox(year)) return '春分の日';
    if (month === 9 && day === calcAutumnalEquinox(year)) return '秋分の日';
    
    return null;
}

// ハッピーマンデーの日付を計算
function getHappyMonday(year, month, weekNum) {
    const firstDay = new Date(year, month - 1, 1);
    const firstMonday = firstDay.getDay() <= 1 
        ? 1 + (1 - firstDay.getDay())
        : 1 + (8 - firstDay.getDay());
    return firstMonday + (weekNum - 1) * 7;
}

// 春分の日を計算（簡易版：2000年〜2099年対応）
function calcVernalEquinox(year) {
    if (year >= 2000 && year <= 2099) {
        return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
    }
    return 21; // デフォルト
}

// 秋分の日を計算（簡易版：2000年〜2099年対応）
function calcAutumnalEquinox(year) {
    if (year >= 2000 && year <= 2099) {
        return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
    }
    return 23; // デフォルト
}

// 祝日かどうかを判定（外部から呼び出し可能）
function isJapaneseHoliday(date) {
    return getJapaneseHoliday(date) !== null;
}

// ========================================
// 給料日・年金支給日関連の関数
// ========================================

// 給料日設定（デフォルト値）
const PAYDAY_SETTINGS = {
    salaryDays: [25], // 給料日（複数設定可能）
    pensionEnabled: true // 年金支給日を表示するか
};

// 給料日・年金支給日の情報を取得
function getPayDayInfo(date) {
    const result = [];
    const d = new Date(date);
    const day = d.getDate();
    const month = d.getMonth() + 1; // 1-12
    const dayOfWeek = d.getDay(); // 0=日, 6=土
    
    // 給料日チェック
    PAYDAY_SETTINGS.salaryDays.forEach(salaryDay => {
        if (isPayDay(d, salaryDay)) {
            result.push({
                type: 'salary',
                icon: '💰',
                label: '給料日',
                shortLabel: '給料日'
            });
        }
    });
    
    // 年金支給日チェック（偶数月の15日、土日祝の場合は直前の平日）
    if (PAYDAY_SETTINGS.pensionEnabled && isPensionDay(d)) {
        result.push({
            type: 'pension',
            icon: '👴',
            label: '年金支給日',
            shortLabel: '年金'
        });
    }
    
    return result;
}

// 給料日かどうかを判定（土日の場合は直前の平日）
function isPayDay(date, salaryDay) {
    const d = new Date(date);
    const day = d.getDate();
    const year = d.getFullYear();
    const month = d.getMonth();
    
    // その月の給料日を計算
    let payDate = new Date(year, month, salaryDay);
    
    // 給料日が存在しない場合（例：2月30日）は月末に調整
    if (payDate.getMonth() !== month) {
        payDate = new Date(year, month + 1, 0); // 月末日
    }
    
    // 土日の場合は直前の平日に調整
    while (payDate.getDay() === 0 || payDate.getDay() === 6) {
        payDate.setDate(payDate.getDate() - 1);
    }
    
    return d.getDate() === payDate.getDate() && 
           d.getMonth() === payDate.getMonth() && 
           d.getFullYear() === payDate.getFullYear();
}

// 年金支給日かどうかを判定（偶数月の15日、土日の場合は直前の平日）
function isPensionDay(date) {
    const d = new Date(date);
    const month = d.getMonth() + 1; // 1-12
    
    // 偶数月のみ
    if (month % 2 !== 0) return false;
    
    const year = d.getFullYear();
    
    // その月の15日を取得
    let pensionDate = new Date(year, d.getMonth(), 15);
    
    // 土日の場合は直前の平日に調整
    while (pensionDate.getDay() === 0 || pensionDate.getDay() === 6) {
        pensionDate.setDate(pensionDate.getDate() - 1);
    }
    
    return d.getDate() === pensionDate.getDate() && 
           d.getMonth() === pensionDate.getMonth() && 
           d.getFullYear() === pensionDate.getFullYear();
}

// ========================================
// 天気予報関連の関数
// ========================================

// 天気コードからアイコンと説明を取得
function getWeatherInfo(weatherCode) {
    const weatherMap = {
        0: { icon: '☀️', desc: '快晴' },
        1: { icon: '🌤️', desc: '晴れ' },
        2: { icon: '⛅', desc: '曇りがち' },
        3: { icon: '☁️', desc: '曇り' },
        45: { icon: '🌫️', desc: '霧' },
        48: { icon: '🌫️', desc: '着氷霧' },
        51: { icon: '🌧️', desc: '弱い霧雨' },
        53: { icon: '🌧️', desc: '霧雨' },
        55: { icon: '🌧️', desc: '強い霧雨' },
        56: { icon: '🌧️', desc: '着氷霧雨' },
        57: { icon: '🌧️', desc: '強い着氷霧雨' },
        61: { icon: '🌧️', desc: '弱い雨' },
        63: { icon: '🌧️', desc: '雨' },
        65: { icon: '🌧️', desc: '強い雨' },
        66: { icon: '🌧️', desc: '着氷性の雨' },
        67: { icon: '🌧️', desc: '強い着氷性の雨' },
        71: { icon: '❄️', desc: '弱い雪' },
        73: { icon: '❄️', desc: '雪' },
        75: { icon: '❄️', desc: '強い雪' },
        77: { icon: '🌨️', desc: '霧雪' },
        80: { icon: '🌦️', desc: 'にわか雨' },
        81: { icon: '🌧️', desc: '強いにわか雨' },
        82: { icon: '⛈️', desc: '激しいにわか雨' },
        85: { icon: '🌨️', desc: 'にわか雪' },
        86: { icon: '❄️', desc: '強いにわか雪' },
        95: { icon: '⛈️', desc: '雷雨' },
        96: { icon: '⛈️', desc: '雷雨（雹）' },
        99: { icon: '⛈️', desc: '激しい雷雨（雹）' }
    };
    return weatherMap[weatherCode] || { icon: '❓', desc: '不明' };
}

// 週間天気予報を取得（今年＋昨年比較）
// 週ごとの天気キャッシュと進行中リクエストの中断用
const weatherCache = {};
let weatherAbortController = null;

async function fetchWeatherData() {
    try {
        // 表示している週の日付範囲を計算
        const startDate = formatDate(state.currentWeekStart);
        const endDate = new Date(state.currentWeekStart);
        endDate.setDate(endDate.getDate() + 6);
        const endDateStr = formatDate(endDate);

        // 同じ週を再表示した時はキャッシュから即反映（APIを叩かない）
        if (weatherCache[startDate]) {
            state.weatherData = weatherCache[startDate];
            render();
            renderOrderAdvisorExtended();
            return;
        }

        // 週送り連打時は前のリクエストを中断し、古いレスポンスでの巻き戻りを防ぐ
        if (weatherAbortController) weatherAbortController.abort();
        weatherAbortController = new AbortController();
        const signal = weatherAbortController.signal;

        // 昨年の同じ期間を計算
        const lastYearStart = new Date(state.currentWeekStart);
        lastYearStart.setFullYear(lastYearStart.getFullYear() - 1);
        const lastYearEnd = new Date(endDate);
        lastYearEnd.setFullYear(lastYearEnd.getFullYear() - 1);
        const lastYearStartStr = formatDate(lastYearStart);
        const lastYearEndStr = formatDate(lastYearEnd);

        // 今年の天気予報を取得
        const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${STORE_LOCATION.latitude}&longitude=${STORE_LOCATION.longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Asia/Tokyo&start_date=${startDate}&end_date=${endDateStr}`;

        // 昨年の過去データを取得（Open-Meteo Archive API）
        const archiveUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${STORE_LOCATION.latitude}&longitude=${STORE_LOCATION.longitude}&daily=temperature_2m_max,temperature_2m_min&timezone=Asia/Tokyo&start_date=${lastYearStartStr}&end_date=${lastYearEndStr}`;

        // 両方のAPIを並列で呼び出し
        const [forecastRes, archiveRes] = await Promise.all([
            fetch(forecastUrl, { signal }),
            fetch(archiveUrl, { signal })
        ]);

        if (!forecastRes.ok) throw new Error('天気データの取得に失敗しました');

        const forecastData = await forecastRes.json();

        // 昨年データを日付マップに整理
        const lastYearData = {};
        if (archiveRes.ok) {
            const archiveData = await archiveRes.json();
            if (archiveData.daily && archiveData.daily.time) {
                archiveData.daily.time.forEach((date, index) => {
                    lastYearData[date] = {
                        tempMax: Math.round(archiveData.daily.temperature_2m_max[index]),
                        tempMin: Math.round(archiveData.daily.temperature_2m_min[index])
                    };
                });
            }
        }

        // 日付別に天気データを整理
        state.weatherData = {};
        if (forecastData.daily && forecastData.daily.time) {
            forecastData.daily.time.forEach((date, index) => {
                // 今年の日付から昨年の対応日付を計算
                const currentDate = new Date(date);
                const lastYearDate = new Date(currentDate);
                lastYearDate.setFullYear(lastYearDate.getFullYear() - 1);
                const lastYearDateStr = formatDate(lastYearDate);

                const lastYear = lastYearData[lastYearDateStr];

                state.weatherData[date] = {
                    weatherCode: forecastData.daily.weather_code[index],
                    tempMax: Math.round(forecastData.daily.temperature_2m_max[index]),
                    tempMin: Math.round(forecastData.daily.temperature_2m_min[index]),
                    // 昨年データ
                    lastYearTempMax: lastYear ? lastYear.tempMax : null,
                    lastYearTempMin: lastYear ? lastYear.tempMin : null
                };
            });
        }

        // 取得結果を週単位でキャッシュ
        weatherCache[startDate] = state.weatherData;

        // 天気データが更新されたら再描画
        render();
        // 拡張版発注アドバイザーを更新
        renderOrderAdvisorExtended();
    } catch (error) {
        // 週送り連打による中断は正常系なので握りつぶす
        if (error.name === 'AbortError') return;
        console.error('天気データ取得エラー:', error);
    }
}

// ========================================
// 発注アドバイザー機能（拡張版）
// ========================================

// 8カテゴリの定義（サブカテゴリ付き）
const ORDER_CATEGORIES = [
    {
        id: 'rice', name: '米飯', icon: '🍙', stable: true,
        subcategories: [
            { id: 'bento', name: '弁当', tempEffect: 'slight_warm' },
            { id: 'onigiri', name: 'おにぎり', tempEffect: 'neutral' },
            { id: 'sushi', name: '寿司類', tempEffect: 'neutral' }
        ]
    },
    {
        id: 'bread', name: '調理パン', icon: '🥐',
        subcategories: [
            { id: 'savory_warm', name: '惣菜パン（温）', tempEffect: 'warm' },
            { id: 'sandwich_cold', name: 'サンド類（冷）', tempEffect: 'cold' },
            { id: 'sweet_bread', name: '菓子パン', tempEffect: 'neutral' }
        ]
    },
    {
        id: 'noodles', name: '麺類その他', icon: '🍜', highImpact: true,
        subcategories: [
            { id: 'ramen', name: 'ラーメン（温）', tempEffect: 'hot_strong' },
            { id: 'udon_soba', name: 'うどん・そば（温）', tempEffect: 'hot_strong' },
            { id: 'cup_noodle', name: 'カップ麺', tempEffect: 'warm' },
            { id: 'cold_noodle', name: '冷やし麺', tempEffect: 'cold_strong' }
        ]
    },
    {
        id: 'dessert', name: 'デザート', icon: '🍰',
        subcategories: [
            { id: 'ice', name: 'アイス', tempEffect: 'cold_strong' },
            { id: 'jelly', name: 'ゼリー・プリン', tempEffect: 'cold' },
            { id: 'cream_puff', name: 'シュークリーム系', tempEffect: 'slight_cold' }
        ]
    },
    {
        id: 'pastry', name: 'ペストリー', icon: '🥧', stable: true,
        subcategories: [
            { id: 'baked', name: '焼き菓子', tempEffect: 'neutral' },
            { id: 'donut', name: 'ドーナツ', tempEffect: 'neutral' },
            { id: 'tart', name: 'タルト', tempEffect: 'neutral' }
        ]
    },
    {
        id: 'salad', name: 'サラダ・惣菜', icon: '🥗',
        subcategories: [
            { id: 'salad', name: 'サラダ', tempEffect: 'cold' },
            { id: 'hot_deli', name: '温惣菜（グラタン等）', tempEffect: 'hot_strong' },
            { id: 'chilled_deli', name: 'チルド惣菜', tempEffect: 'slight_cold' }
        ]
    },
    {
        id: 'delica', name: '7Pデリカ', icon: '🍱',
        subcategories: [
            { id: 'oden', name: 'おでん', tempEffect: 'hot_max' },
            { id: 'nikuman', name: '中華まん', tempEffect: 'hot_max' },
            { id: 'fryer', name: 'フライヤー商品', tempEffect: 'warm' }
        ]
    },
    {
        id: 'milk', name: '牛乳乳飲料', icon: '🥛', stable: true,
        subcategories: [
            { id: 'milk', name: '牛乳', tempEffect: 'neutral' },
            { id: 'yogurt', name: 'ヨーグルト', tempEffect: 'neutral' },
            { id: 'coffee', name: 'コーヒー飲料', tempEffect: 'neutral' }
        ]
    }
];

// 旧カテゴリ（互換性のため保持）
const PRODUCT_CATEGORIES = [
    { id: 'onigiri', name: 'おにぎり', icon: '🍙' },
    { id: 'bento', name: '弁当', icon: '🍱' },
    { id: 'sandwich', name: 'サンドイッチ', icon: '🥪' },
    { id: 'cold_noodle', name: '調理麺(冷)', icon: '🍜' },
    { id: 'hot_noodle', name: '調理麺(温)', icon: '🍲' },
    { id: 'gratin', name: 'グラタン・ドリア', icon: '🧀' },
    { id: 'spaghetti', name: 'スパゲティ', icon: '🍝' },
    { id: 'salad', name: 'サラダ', icon: '🥗' },
    { id: 'sozai', name: '惣菜', icon: '🍳' },
    { id: 'pastry', name: 'ペストリー', icon: '🥐' },
    { id: 'dessert', name: 'デザート', icon: '🍰' }
];

// 気温帯の判定
function getTemperatureZone(temp) {
    if (temp <= 0) return { zone: 'extreme_cold', label: '極寒', effect: 'hot_max', color: '#3b82f6' };
    if (temp <= 5) return { zone: 'severe_cold', label: '厳寒', effect: 'hot_high', color: '#60a5fa' };
    if (temp <= 10) return { zone: 'cold', label: '寒い', effect: 'hot_mid', color: '#93c5fd' };
    if (temp <= 15) return { zone: 'cool', label: '涼しい', effect: 'slight_hot', color: '#a5b4fc' };
    if (temp <= 20) return { zone: 'comfortable', label: '快適', effect: 'neutral', color: '#c4b5fd' };
    if (temp <= 25) return { zone: 'warm', label: '暖かい', effect: 'slight_cold', color: '#fcd34d' };
    if (temp <= 30) return { zone: 'hot', label: '暑い', effect: 'cold_mid', color: '#fb923c' };
    return { zone: 'extreme_hot', label: '猛暑', effect: 'cold_max', color: '#ef4444' };
}

// tempEffectに基づいて推奨値（%）を計算
function calculateTempEffectPercentage(tempEffect, tempZone) {
    const effectMatrix = {
        // 温かい商品への影響
        hot_max: { extreme_cold: 35, severe_cold: 30, cold: 25, cool: 15, comfortable: 0, warm: -10, hot: -20, extreme_hot: -30 },
        hot_strong: { extreme_cold: 30, severe_cold: 25, cold: 20, cool: 10, comfortable: 0, warm: -15, hot: -25, extreme_hot: -35 },
        warm: { extreme_cold: 15, severe_cold: 12, cold: 10, cool: 5, comfortable: 0, warm: -5, hot: -10, extreme_hot: -15 },
        slight_warm: { extreme_cold: 10, severe_cold: 8, cold: 5, cool: 3, comfortable: 0, warm: -3, hot: -5, extreme_hot: -8 },
        // 中立
        neutral: { extreme_cold: 0, severe_cold: 0, cold: 0, cool: 0, comfortable: 0, warm: 0, hot: 0, extreme_hot: 0 },
        // 冷たい商品への影響
        slight_cold: { extreme_cold: -8, severe_cold: -5, cold: -3, cool: 0, comfortable: 0, warm: 3, hot: 5, extreme_hot: 8 },
        cold: { extreme_cold: -15, severe_cold: -12, cold: -10, cool: -5, comfortable: 0, warm: 5, hot: 10, extreme_hot: 15 },
        cold_strong: { extreme_cold: -40, severe_cold: -35, cold: -25, cool: -15, comfortable: 0, warm: 10, hot: 20, extreme_hot: 30 }
    };

    return effectMatrix[tempEffect]?.[tempZone.zone] || 0;
}

// カテゴリ別アドバイス計算
function calculateCategoryAdvice(category, weatherData, dayOfWeek) {
    if (!weatherData) return null;

    const { tempMax, tempMin, lastYearTempMax } = weatherData;
    const avgTemp = (tempMax + tempMin) / 2;
    const tempZone = getTemperatureZone(avgTemp);

    // 昨年比を計算
    const lastYearDiff = lastYearTempMax !== null ? tempMax - lastYearTempMax : null;

    // サブカテゴリ別の推奨値を計算
    const subcategoryAdvice = category.subcategories.map(sub => {
        let percentage = calculateTempEffectPercentage(sub.tempEffect, tempZone);

        // 昨年比による調整（±5°C以上の差がある場合）
        if (lastYearDiff !== null && Math.abs(lastYearDiff) >= 5) {
            const isHotProduct = ['hot_max', 'hot_strong', 'warm', 'slight_warm'].includes(sub.tempEffect);
            const isColdProduct = ['cold_strong', 'cold', 'slight_cold'].includes(sub.tempEffect);

            if (lastYearDiff < 0 && isHotProduct) {
                percentage += Math.min(10, Math.abs(lastYearDiff));
            } else if (lastYearDiff > 0 && isColdProduct) {
                percentage += Math.min(10, lastYearDiff);
            }
        }

        return {
            ...sub,
            percentage: Math.round(percentage)
        };
    });

    // カテゴリ全体の推奨値（サブカテゴリの平均）
    const avgPercentage = Math.round(
        subcategoryAdvice.reduce((sum, sub) => sum + sub.percentage, 0) / subcategoryAdvice.length
    );

    return {
        ...category,
        percentage: avgPercentage,
        subcategoryAdvice,
        tempZone
    };
}

// 全カテゴリのアドバイス生成
function generateAllCategoryAdvice(weatherData) {
    if (!weatherData) return null;

    const today = new Date();
    const dayOfWeek = today.getDay();
    const dayNames = ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'];

    const { weatherCode, tempMax, tempMin, lastYearTempMax, lastYearTempMin } = weatherData;
    const avgTemp = (tempMax + tempMin) / 2;
    const tempZone = getTemperatureZone(avgTemp);
    const weatherInfo = getWeatherInfo(weatherCode);
    const lastYearDiff = lastYearTempMax !== null ? tempMax - lastYearTempMax : null;

    const categories = ORDER_CATEGORIES.map(cat =>
        calculateCategoryAdvice(cat, weatherData, dayOfWeek)
    );

    return {
        weather: weatherInfo,
        tempMax,
        tempMin,
        avgTemp,
        tempZone,
        lastYearDiff,
        dayOfWeek,
        dayName: dayNames[dayOfWeek],
        categories
    };
}

// 日次チェックリスト保存
function saveDailyChecklist(categoryId, date, data) {
    const key = `${date}-${categoryId}`;
    const checklistData = {
        id: key,
        date,
        categoryId,
        ...data,
        updatedAt: new Date().toISOString()
    };

    database.ref(`dailyChecklist/${key}`).set(checklistData);
    state.dailyChecklist[key] = checklistData;
}

// カテゴリメモ保存
function saveCategoryMemo(categoryId, date, content, tags = []) {
    const id = Date.now().toString();
    const memoData = {
        id,
        date,
        categoryId,
        content,
        tags,
        createdAt: new Date().toISOString()
    };

    state.categoryMemos.push(memoData);
    saveToFirebase('categoryMemos', state.categoryMemos);
}

// 蓄積データからの傾向計算
function calculateTrends(categoryId, days = 7) {
    const today = new Date();
    const trends = {
        avgWaste: null,
        avgShortage: null,
        avgSales: null,
        memoCount: 0,
        commonTags: []
    };

    const wasteScores = [];
    const shortageScores = [];
    const salesScores = [];
    const tagCounts = {};

    for (let i = 0; i < days; i++) {
        const date = new Date(today);
        date.setDate(date.getDate() - i);
        const dateStr = formatDate(date);
        const key = `${dateStr}-${categoryId}`;

        const checklist = state.dailyChecklist[key];
        if (checklist) {
            const wasteScore = { high: 3, normal: 2, low: 1 }[checklist.waste] || 2;
            const shortageScore = { yes: 3, few: 2, none: 1 }[checklist.shortage] || 1;
            const salesScore = { good: 3, normal: 2, poor: 1 }[checklist.sales] || 2;

            wasteScores.push(wasteScore);
            shortageScores.push(shortageScore);
            salesScores.push(salesScore);
        }
    }

    // メモとタグの集計
    state.categoryMemos
        .filter(m => m.categoryId === categoryId)
        .forEach(m => {
            trends.memoCount++;
            m.tags?.forEach(tag => {
                tagCounts[tag] = (tagCounts[tag] || 0) + 1;
            });
        });

    if (wasteScores.length > 0) {
        trends.avgWaste = wasteScores.reduce((a, b) => a + b, 0) / wasteScores.length;
        trends.avgShortage = shortageScores.reduce((a, b) => a + b, 0) / shortageScores.length;
        trends.avgSales = salesScores.reduce((a, b) => a + b, 0) / salesScores.length;
    }

    // よく使われるタグ上位3つ
    trends.commonTags = Object.entries(tagCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([tag]) => tag);

    return trends;
}

// 天気・気温に基づく発注アドバイスを生成
function generateOrderAdvice(weatherData) {
    if (!weatherData) return null;

    const { weatherCode, tempMax, tempMin, lastYearTempMax, lastYearTempMin } = weatherData;
    const avgTemp = (tempMax + tempMin) / 2;
    const weatherInfo = getWeatherInfo(weatherCode);

    // 天気の状態を判定
    const isRainy = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(weatherCode);
    const isSnowy = [71, 73, 75, 77, 85, 86].includes(weatherCode);
    const isSunny = [0, 1].includes(weatherCode);
    const isCloudy = [2, 3].includes(weatherCode);

    // 昨年との気温差
    const tempDiff = lastYearTempMax !== null ? tempMax - lastYearTempMax : null;

    // 各カテゴリのアドバイスを生成
    const advice = PRODUCT_CATEGORIES.map(category => {
        let trend = 0; // -2〜+2 の範囲
        let reasons = [];

        // 気温による影響
        if (avgTemp >= 28) {
            // 猛暑日
            switch (category.id) {
                case 'cold_noodle':
                    trend += 2;
                    reasons.push('猛暑で冷たい麺類の需要増');
                    break;
                case 'salad':
                    trend += 2;
                    reasons.push('暑さでさっぱり需要増');
                    break;
                case 'dessert':
                    trend += 2;
                    reasons.push('冷たいデザート需要増');
                    break;
                case 'hot_noodle':
                    trend -= 2;
                    reasons.push('暑さで温かい麺類の需要減');
                    break;
                case 'gratin':
                    trend -= 2;
                    reasons.push('暑さで温かい料理の需要減');
                    break;
                case 'spaghetti':
                    trend -= 1;
                    reasons.push('暑さで温かい料理の需要やや減');
                    break;
            }
        } else if (avgTemp >= 25) {
            // 夏日
            switch (category.id) {
                case 'cold_noodle':
                    trend += 1;
                    reasons.push('暑さで冷たい麺類の需要増');
                    break;
                case 'salad':
                    trend += 1;
                    reasons.push('暑さでさっぱり需要増');
                    break;
                case 'dessert':
                    trend += 1;
                    reasons.push('冷たいデザート需要増');
                    break;
                case 'hot_noodle':
                    trend -= 1;
                    reasons.push('暑さで温かい麺類の需要減');
                    break;
                case 'gratin':
                    trend -= 1;
                    reasons.push('暑さで温かい料理の需要減');
                    break;
            }
        } else if (avgTemp <= 5) {
            // 厳冬
            switch (category.id) {
                case 'hot_noodle':
                    trend += 2;
                    reasons.push('寒さで温かい麺類の需要増');
                    break;
                case 'gratin':
                    trend += 2;
                    reasons.push('寒さで温かい料理の需要増');
                    break;
                case 'sozai':
                    trend += 1;
                    reasons.push('温かい惣菜の需要増');
                    break;
                case 'cold_noodle':
                    trend -= 2;
                    reasons.push('寒さで冷たい麺類の需要減');
                    break;
                case 'salad':
                    trend -= 1;
                    reasons.push('寒さで冷たい食品の需要減');
                    break;
            }
        } else if (avgTemp <= 10) {
            // 寒い日
            switch (category.id) {
                case 'hot_noodle':
                    trend += 1;
                    reasons.push('寒さで温かい麺類の需要増');
                    break;
                case 'gratin':
                    trend += 1;
                    reasons.push('寒さで温かい料理の需要増');
                    break;
                case 'cold_noodle':
                    trend -= 1;
                    reasons.push('寒さで冷たい麺類の需要減');
                    break;
            }
        }

        // 天気による影響
        if (isRainy) {
            switch (category.id) {
                case 'bento':
                    trend += 1;
                    reasons.push('雨天で自宅需要増');
                    break;
                case 'sozai':
                    trend += 1;
                    reasons.push('雨天で巣ごもり需要増');
                    break;
                case 'sandwich':
                    trend -= 1;
                    reasons.push('雨天で外出減少');
                    break;
            }
        } else if (isSnowy) {
            // 雪の日は全体的に来店減少
            if (!['bento', 'sozai', 'hot_noodle', 'gratin'].includes(category.id)) {
                trend -= 1;
                reasons.push('雪天で来店減少');
            }
        } else if (isSunny) {
            switch (category.id) {
                case 'sandwich':
                    trend += 1;
                    reasons.push('行楽需要増');
                    break;
                case 'onigiri':
                    trend += 1;
                    reasons.push('外出・行楽需要増');
                    break;
            }
        }

        // 曜日による影響（週末は行楽需要）
        const today = new Date();
        const dayOfWeek = today.getDay();
        if (dayOfWeek === 0 || dayOfWeek === 6) {
            if (['onigiri', 'sandwich', 'bento'].includes(category.id) && isSunny) {
                trend += 1;
                if (!reasons.some(r => r.includes('行楽'))) {
                    reasons.push('週末行楽需要');
                }
            }
        }

        // 昨年比較による調整
        if (tempDiff !== null && Math.abs(tempDiff) >= 5) {
            if (tempDiff > 0) {
                // 昨年より暑い
                if (['cold_noodle', 'salad', 'dessert'].includes(category.id)) {
                    trend += 1;
                    reasons.push(`昨年より${tempDiff}°C高い`);
                }
            } else {
                // 昨年より寒い
                if (['hot_noodle', 'gratin', 'sozai'].includes(category.id)) {
                    trend += 1;
                    reasons.push(`昨年より${Math.abs(tempDiff)}°C低い`);
                }
            }
        }

        // trendを-2〜+2に制限
        trend = Math.max(-2, Math.min(2, trend));

        return {
            ...category,
            trend,
            reasons: reasons.length > 0 ? reasons : ['通常通り']
        };
    });

    // 注意事項を生成
    const notes = [];
    if (isSnowy) {
        notes.push('雪天のため来店客数の大幅減少が予想されます。廃棄リスクを考慮し、発注量を控えめに。');
    }
    if (isRainy) {
        notes.push('雨天のため来店客数がやや減少する可能性があります。');
    }
    if (tempDiff !== null && tempDiff >= 5) {
        notes.push(`昨年同期より${tempDiff}°C高いため、季節を先取りした商品構成を検討。`);
    }
    if (tempDiff !== null && tempDiff <= -5) {
        notes.push(`昨年同期より${Math.abs(tempDiff)}°C低いため、季節商品の切り替えを遅らせることを検討。`);
    }

    return {
        weather: weatherInfo,
        tempMax,
        tempMin,
        tempDiff,
        categories: advice,
        notes
    };
}

// 発注アドバイザーを描画
function renderOrderAdvisor() {
    const container = document.getElementById('orderAdvisor');
    const content = document.getElementById('advisorContent');
    if (!container || !content) return;

    // 今日の天気データを取得
    const today = formatDate(new Date());
    const todayWeather = state.weatherData[today];

    if (!todayWeather) {
        container.style.display = 'none';
        return;
    }

    const advice = generateOrderAdvice(todayWeather);
    if (!advice) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';

    // 天気サマリー
    let html = `
        <div class="advisor-weather-summary">
            <div class="weather-summary-item">
                <span class="weather-summary-label">天気:</span>
                <span class="weather-summary-value">${advice.weather.icon} ${advice.weather.desc}</span>
            </div>
            <div class="weather-summary-item">
                <span class="weather-summary-label">気温:</span>
                <span class="weather-summary-value">
                    <span style="color: #ef4444;">${advice.tempMax}°</span>/<span style="color: #60a5fa;">${advice.tempMin}°</span>
                </span>
            </div>
            ${advice.tempDiff !== null ? `
            <div class="weather-summary-item">
                <span class="weather-summary-label">昨年比:</span>
                <span class="weather-summary-value ${advice.tempDiff > 0 ? 'temp-diff-plus' : 'temp-diff-minus'}">
                    ${advice.tempDiff > 0 ? '+' : ''}${advice.tempDiff}°C
                </span>
            </div>
            ` : ''}
        </div>
    `;

    // カテゴリカード
    html += '<div class="advisor-grid">';
    advice.categories.forEach(cat => {
        const trendClass = cat.trend > 0 ? 'increase' : (cat.trend < 0 ? 'decrease' : '');
        const trendArrow = cat.trend > 0 ? '↑' : (cat.trend < 0 ? '↓' : '→');
        const trendText = cat.trend > 0 ? '増加' : (cat.trend < 0 ? '減少' : '通常');
        const trendColorClass = cat.trend > 0 ? 'up' : (cat.trend < 0 ? 'down' : 'neutral');

        html += `
            <div class="advisor-card ${trendClass}" title="${cat.reasons.join('、')}">
                <span class="advisor-card-icon">${cat.icon}</span>
                <span class="advisor-card-name">${cat.name}</span>
                <span class="advisor-card-trend ${trendColorClass}">
                    ${trendArrow} ${trendText}
                </span>
                <span class="advisor-card-reason">${cat.reasons[0] || ''}</span>
            </div>
        `;
    });
    html += '</div>';

    // 注意事項
    if (advice.notes.length > 0) {
        html += `
            <div class="advisor-notes">
                <div class="advisor-notes-title">
                    <span>⚠️</span>
                    <span>注意事項</span>
                </div>
                <ul class="advisor-notes-list">
                    ${advice.notes.map(note => `<li>${note}</li>`).join('')}
                </ul>
            </div>
        `;
    }

    content.innerHTML = html;

    // トグル機能の初期化
    initAdvisorToggle();
}

// アドバイザーのトグル機能を初期化
function initAdvisorToggle() {
    const header = document.querySelector('.advisor-header');
    const toggle = document.getElementById('advisorToggle');
    const content = document.getElementById('advisorContent');

    if (header && toggle && content) {
        header.onclick = () => {
            toggle.classList.toggle('collapsed');
            content.classList.toggle('collapsed');
        };
    }

    // グループトグルの初期化
    initAdvisorGroupToggle();
    initReportsGroupToggle();
}

// 発注・スケジュール情報グループのトグル
function initAdvisorGroupToggle() {
    const groupHeader = document.getElementById('advisorGroupHeader');
    const groupToggle = document.getElementById('advisorGroupToggle');
    const groupContent = document.getElementById('advisorGroupContent');

    if (groupHeader && groupToggle && groupContent) {
        groupHeader.onclick = () => {
            groupToggle.classList.toggle('collapsed');
            groupContent.classList.toggle('collapsed');
            // グループを開いた時にレポート系データを取得（取得済みなら即描画）
            if (!groupContent.classList.contains('collapsed')) {
                refreshReportSections();
            }
        };
    }

    // 印刷画面グループのトグルも初期化
    initPrintGroupToggle();
}

// 印刷画面グループのトグル
function initPrintGroupToggle() {
    const groupHeader = document.getElementById('printGroupHeader');
    const groupToggle = document.getElementById('printGroupToggle');
    const groupContent = document.getElementById('printGroupContent');

    if (groupHeader && groupToggle && groupContent) {
        groupHeader.onclick = () => {
            groupToggle.classList.toggle('collapsed');
            groupContent.classList.toggle('collapsed');
        };
    }
}

// レポートグループのトグル
function initReportsGroupToggle() {
    const header = document.getElementById('reportsGroupHeader');
    const toggle = document.getElementById('reportsGroupToggle');
    const content = document.getElementById('reportsGroupContent');

    console.log('initReportsGroupToggle called:', { header, toggle, content });

    if (header && toggle && content) {
        // 既存のイベントリスナーを削除するためにcloneで置き換え
        const newHeader = header.cloneNode(true);
        header.parentNode.replaceChild(newHeader, header);
        
        // 新しいヘッダーに対してイベントを設定
        newHeader.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            console.log('Reports header clicked');
            
            const currentToggle = document.getElementById('reportsGroupToggle');
            const currentContent = document.getElementById('reportsGroupContent');
            
            if (currentContent.classList.contains('collapsed')) {
                currentContent.classList.remove('collapsed');
                currentToggle.textContent = '▲';
                currentToggle.classList.remove('collapsed');
            } else {
                currentContent.classList.add('collapsed');
                currentToggle.textContent = '▼';
                currentToggle.classList.add('collapsed');
            }
        });
        
        // タッチイベントも追加
        newHeader.addEventListener('touchend', function(e) {
            e.preventDefault();
            e.stopPropagation();
            
            const currentToggle = document.getElementById('reportsGroupToggle');
            const currentContent = document.getElementById('reportsGroupContent');
            
            if (currentContent.classList.contains('collapsed')) {
                currentContent.classList.remove('collapsed');
                currentToggle.textContent = '▲';
                currentToggle.classList.remove('collapsed');
            } else {
                currentContent.classList.add('collapsed');
                currentToggle.textContent = '▼';
                currentToggle.classList.add('collapsed');
            }
        }, { passive: false });
    }
}

// 拡張版発注アドバイザーを描画
function renderOrderAdvisorExtended() {
    const container = document.getElementById('orderAdvisor');
    const content = document.getElementById('advisorContent');
    if (!container || !content) return;

    // 今日の天気データを取得
    const today = formatDate(new Date());
    const todayWeather = state.weatherData[today];

    if (!todayWeather) {
        container.style.display = 'none';
        return;
    }

    const advice = generateAllCategoryAdvice(todayWeather);
    if (!advice) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';

    // 天気・購買行動パネル
    let html = `
        <div class="advisor-extended">
            <div class="advisor-top-panel">
                <div class="advisor-weather-panel">
                    <div class="weather-main">
                        <span class="weather-icon-large">${advice.weather.icon}</span>
                        <div class="weather-details">
                            <span class="weather-desc">${advice.weather.desc}</span>
                            <span class="weather-temps">
                                <span class="temp-high">${advice.tempMax}°</span> / 
                                <span class="temp-low">${advice.tempMin}°</span>
                            </span>
                            ${advice.lastYearDiff !== null ? `
                            <span class="weather-diff ${advice.lastYearDiff >= 0 ? 'plus' : 'minus'}">
                                昨年比${advice.lastYearDiff >= 0 ? '+' : ''}${advice.lastYearDiff}°C
                            </span>` : ''}
                        </div>
                    </div>
                </div>
                <div class="advisor-behavior-panel">
                    <div class="behavior-title">🧠 購買行動への影響分析</div>
                    <div class="behavior-items">
                        <div class="behavior-item">
                            <span class="behavior-label">気温帯の影響:</span>
                            <span class="behavior-value" style="color: ${advice.tempZone.color}">${advice.avgTemp.toFixed(0)}°C（${advice.tempZone.label}）</span>
                        </div>
                        ${advice.lastYearDiff !== null ? `
                        <div class="behavior-item">
                            <span class="behavior-label">昨年比の影響:</span>
                            <span class="behavior-value ${advice.lastYearDiff >= 0 ? 'plus' : 'minus'}">${advice.lastYearDiff >= 0 ? '+' : ''}${advice.lastYearDiff}°C</span>
                        </div>` : ''}
                        <div class="behavior-item">
                            <span class="behavior-label">曜日の影響:</span>
                            <span class="behavior-value">${advice.dayName}</span>
                        </div>
                    </div>
                </div>
            </div>
    `;

    // カテゴリチップ
    html += '<div class="category-chips">';
    advice.categories.forEach(cat => {
        const percentClass = cat.percentage > 0 ? 'positive' : (cat.percentage < 0 ? 'negative' : 'neutral');
        const percentSign = cat.percentage > 0 ? '+' : '';
        const isSelected = state.selectedAdvisorCategory === cat.id;

        html += `
            <button class="category-chip ${percentClass} ${isSelected ? 'selected' : ''}" 
                    data-category-id="${cat.id}"
                    onclick="selectAdvisorCategory('${cat.id}')">
                <span class="chip-icon">${cat.icon}</span>
                <span class="chip-name">${cat.name}</span>
                <span class="chip-percent">${percentSign}${cat.percentage}%</span>
            </button>
        `;
    });
    html += '</div>';

    // 選択中カテゴリの詳細パネル
    const selectedCat = advice.categories.find(c => c.id === state.selectedAdvisorCategory);
    if (selectedCat) {
        const percentSign = selectedCat.percentage > 0 ? '+' : '';
        const percentClass = selectedCat.percentage > 0 ? 'positive' : (selectedCat.percentage < 0 ? 'negative' : 'neutral');

        html += `
            <div class="category-detail-panel">
                <div class="detail-header">
                    <span class="detail-icon">${selectedCat.icon}</span>
                    <span class="detail-name">${selectedCat.name}</span>
                    <span class="detail-percent ${percentClass}">${percentSign}${selectedCat.percentage}%</span>
                </div>
                <div class="detail-subcategories">
                    <div class="subcategory-title">サブカテゴリ:</div>
                    <div class="subcategory-list">
        `;

        selectedCat.subcategoryAdvice.forEach(sub => {
            const subPercentSign = sub.percentage > 0 ? '+' : '';
            const subPercentClass = sub.percentage > 0 ? 'positive' : (sub.percentage < 0 ? 'negative' : 'neutral');
            html += `
                <div class="subcategory-item">
                    <span class="subcategory-name">・${sub.name}</span>
                    <span class="subcategory-percent ${subPercentClass}">${subPercentSign}${sub.percentage}%</span>
                </div>
            `;
        });

        html += `
                    </div>
                </div>
        `;

        // 日次チェック
        const checklistKey = `${today}-${selectedCat.id}`;
        const existingChecklist = state.dailyChecklist[checklistKey] || {};

        html += `
                <div class="daily-checklist">
                    <div class="checklist-title">✅ 今日の振り返りチェック</div>
                    <div class="checklist-row">
                        <span class="checklist-label">廃棄量:</span>
                        <div class="checklist-options">
                            <button class="checklist-btn ${existingChecklist.waste === 'high' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'waste', 'high')">多い</button>
                            <button class="checklist-btn ${existingChecklist.waste === 'normal' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'waste', 'normal')">普通</button>
                            <button class="checklist-btn ${existingChecklist.waste === 'low' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'waste', 'low')">少ない</button>
                        </div>
                    </div>
                    <div class="checklist-row">
                        <span class="checklist-label">欠品:</span>
                        <div class="checklist-options">
                            <button class="checklist-btn ${existingChecklist.shortage === 'yes' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'shortage', 'yes')">あった</button>
                            <button class="checklist-btn ${existingChecklist.shortage === 'few' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'shortage', 'few')">少し</button>
                            <button class="checklist-btn ${existingChecklist.shortage === 'none' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'shortage', 'none')">なし</button>
                        </div>
                    </div>
                    <div class="checklist-row">
                        <span class="checklist-label">売れ行き:</span>
                        <div class="checklist-options">
                            <button class="checklist-btn ${existingChecklist.sales === 'good' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'sales', 'good')">好調</button>
                            <button class="checklist-btn ${existingChecklist.sales === 'normal' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'sales', 'normal')">普通</button>
                            <button class="checklist-btn ${existingChecklist.sales === 'poor' ? 'selected' : ''}" 
                                    onclick="updateChecklist('${selectedCat.id}', 'sales', 'poor')">不調</button>
                        </div>
                    </div>
                </div>
        `;

        // メモ入力
        html += `
                <div class="category-memo">
                    <div class="memo-title">📝 メモ</div>
                    <div class="memo-input-row">
                        <input type="text" id="categoryMemoInput" class="memo-input" 
                               placeholder="気づいたことをメモ..." />
                        <button class="memo-save-btn" onclick="saveCurrentMemo('${selectedCat.id}')">保存</button>
                    </div>
                    <div class="quick-tags">
                        <span class="quick-tag-label">クイックタグ:</span>
        `;

        // カテゴリに応じたクイックタグ
        const quickTags = getQuickTagsForCategory(selectedCat.id);
        quickTags.forEach(tag => {
            html += `<button class="quick-tag" onclick="addQuickTag('${selectedCat.id}', '${tag}')">${tag}</button>`;
        });

        html += `
                    </div>
                </div>
            </div>
        `;
    }

    html += '</div>';
    content.innerHTML = html;

    // トグル機能の初期化
    initAdvisorToggle();
}

// カテゴリ選択
function selectAdvisorCategory(categoryId) {
    state.selectedAdvisorCategory = state.selectedAdvisorCategory === categoryId ? null : categoryId;
    renderOrderAdvisorExtended();
}

// チェックリスト更新
function updateChecklist(categoryId, field, value) {
    const today = formatDate(new Date());
    const key = `${today}-${categoryId}`;
    const existing = state.dailyChecklist[key] || {};

    saveDailyChecklist(categoryId, today, {
        ...existing,
        [field]: value
    });

    renderOrderAdvisorExtended();
}

// 現在のメモを保存
function saveCurrentMemo(categoryId) {
    const input = document.getElementById('categoryMemoInput');
    if (!input || !input.value.trim()) return;

    const today = formatDate(new Date());
    saveCategoryMemo(categoryId, today, input.value.trim());
    input.value = '';

    showToast('メモを保存しました');
}

// クイックタグを追加
function addQuickTag(categoryId, tag) {
    const today = formatDate(new Date());
    saveCategoryMemo(categoryId, today, tag, [tag]);
    showToast(`"${tag}" を保存しました`);
}

// カテゴリ別クイックタグ取得
function getQuickTagsForCategory(categoryId) {
    const tagMap = {
        rice: ['弁当好調', '弁当廃棄多', 'おにぎり欠品'],
        bread: ['サンド好調', '惣菜パン人気', 'パン全体廃棄'],
        noodles: ['ラーメン絶好調', '冷やし麺廃棄', 'カップ麺欠品'],
        dessert: ['アイス好調', 'デザート廃棄', 'プリン欠品'],
        pastry: ['ドーナツ人気', '焼き菓子廃棄', 'タルト好調'],
        salad: ['サラダ好調', 'グラタン人気', '惣菜廃棄'],
        delica: ['おでん絶好調', '中華まん人気', 'フライヤー欠品'],
        milk: ['牛乳安定', 'コーヒー人気', 'ヨーグルト廃棄']
    };
    return tagMap[categoryId] || ['好調', '廃棄', '欠品'];
}

// ========================================
// 非デイリー発注アドバイザー機能
// ========================================

// 非デイリー商品カテゴリ
const NON_DAILY_CATEGORIES = {
    snacks: { name: 'お菓子', icon: '🍪' },
    drinks: { name: 'ドリンク', icon: '🥤' },
    ice: { name: 'アイス', icon: '🍦' },
    misc: { name: '雑貨', icon: '🧴' },
    processed: { name: '加工食品', icon: '🥫' },
    character: { name: '流行しているキャラクター', icon: '⭐' }
};

// 非デイリーアドバイザーを描画
function renderNonDailyAdvisor() {
    const container = document.getElementById('nonDailyAdvisor');
    const content = document.getElementById('nonDailyContent');
    if (!container || !content) return;

    // 管理者の場合はデータがなくても表示（追加できるように）
    if (state.nonDailyAdvice.length === 0 && !state.isAdmin) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';

    // 現在のフィルター状態を取得
    const currentFilter = state.nonDailyFilter || 'all';

    // フィルタリング
    let filteredAdvice = [...state.nonDailyAdvice];
    if (currentFilter !== 'all') {
        filteredAdvice = filteredAdvice.filter(a => a.category === currentFilter);
    }

    // 更新日時順にソート
    const sortedAdvice = filteredAdvice.sort((a, b) =>
        new Date(b.updatedAt) - new Date(a.updatedAt)
    );

    // フィルタータブを構築
    let html = `
        <div class="filter-tabs non-daily-filter-tabs">
            <button class="filter-tab ${currentFilter === 'all' ? 'active' : ''}" onclick="filterNonDailyByCategory('all')">すべて</button>
            ${Object.entries(NON_DAILY_CATEGORIES).map(([key, cat]) =>
        `<button class="filter-tab ${currentFilter === key ? 'active' : ''}" onclick="filterNonDailyByCategory('${key}')">${cat.icon} ${cat.name}</button>`
    ).join('')}
        </div>
    `;

    // 管理者向けに追加ボタンを表示
    if (state.isAdmin) {
        const selectedCategory = currentFilter !== 'all' ? currentFilter : '';
        html += `
            <div class="non-daily-admin-actions">
                <button class="btn btn-primary btn-sm" onclick="openNonDailyAdviceFormWithCategory('${selectedCategory}')">+ 新規追加</button>
            </div>
        `;
    }

    html += '<div class="non-daily-advice-grid">';

    if (sortedAdvice.length === 0) {
        html += '<p class="no-advice-message">該当するアドバイスはありません</p>';
    } else {
        sortedAdvice.forEach(advice => {
            const category = NON_DAILY_CATEGORIES[advice.category] || NON_DAILY_CATEGORIES.character;
            const updatedDate = new Date(advice.updatedAt);
            const dateStr = `${updatedDate.getMonth() + 1}/${updatedDate.getDate()}`;

            html += `
                <div class="non-daily-advice-card" data-category="${advice.category}">
                    <span class="advice-card-icon">${category.icon}</span>
                    <div class="advice-card-body">
                        <div class="advice-card-title">${advice.title}</div>
                        <div class="advice-card-content">${advice.content.replace(/\n/g, '<br>')}</div>
                        <div class="advice-card-meta">
                            <span class="advice-card-category">${category.name}</span>
                            ${advice.source ? `<span class="advice-card-source">📱 ${advice.source}</span>` : ''}
                            <span class="advice-card-date">🕐 ${dateStr}</span>
                        </div>
                        ${state.isAdmin ? `
                        <div class="advice-card-actions">
                            <button class="btn btn-sm btn-secondary" onclick="openNonDailyAdviceForm('${advice.id}')">✏️ 編集</button>
                            <button class="btn btn-sm btn-danger" onclick="deleteNonDailyAdvice('${advice.id}')">🗑️ 削除</button>
                        </div>
                        ` : ''}
                    </div>
                </div>
            `;
        });
    }

    html += '</div>';
    content.innerHTML = html;

    // トグル機能の初期化
    initNonDailyToggle();
}

// 非デイリーアドバイザーのトグル機能を初期化
function initNonDailyToggle() {
    const container = document.getElementById('nonDailyAdvisor');
    if (!container) return;

    const header = container.querySelector('.advisor-header');
    const toggle = document.getElementById('nonDailyToggle');
    const content = document.getElementById('nonDailyContent');

    if (header && toggle && content) {
        header.onclick = () => {
            toggle.classList.toggle('collapsed');
            content.classList.toggle('collapsed');
        };
    }
}

// ========================================
// 週次インテリジェンス（マクロ環境）
// ========================================

// 管理者用 週次インテリジェンス（マクロ環境）管理画面
// コンビニ3社 新商品ヒット予測レポート管理画面
function renderTrendReportsAdmin(container) {
    const reports = state.trendReports || [];
    
    // 更新日時順にソート（新しい順）
    const sortedReports = [...reports].sort((a, b) => 
        new Date(b.updatedAt || b.createdAt || b.uploadedAt) - new Date(a.updatedAt || a.createdAt || a.uploadedAt)
    );

    let html = `
        <div class="new-product-admin-container">
            <div class="new-product-admin-header">
                <h3>📊 コンビニ3社 新商品ヒット予測レポート管理</h3>
                <p class="header-description">コンビニ3社 新商品ヒット予測レポートを登録・管理します。登録した内容は「発注・スケジュール情報」→「レポート」に表示されます。</p>
                <button class="btn btn-primary" onclick="openAddTrendReportModal()">+ コンビニ3社 新商品ヒット予測レポート追加</button>
            </div>
            
            <div class="new-product-admin-list">
    `;

    if (sortedReports.length === 0) {
        html += '<p class="no-data-message">コンビニ3社 新商品ヒット予測レポートがまだ登録されていません。<br>「+ コンビニ3社 新商品ヒット予測レポート追加」ボタンから追加してください。</p>';
    } else {
        sortedReports.forEach(report => {
            const createdDate = new Date(report.createdAt || report.uploadedAt);
            const dateStr = `${createdDate.getFullYear()}/${createdDate.getMonth() + 1}/${createdDate.getDate()}`;
            const updatedDate = report.updatedAt ? new Date(report.updatedAt) : null;
            const updatedStr = updatedDate ? `${updatedDate.getFullYear()}/${updatedDate.getMonth() + 1}/${updatedDate.getDate()}` : null;
            
            // 古い形式（ファイルアップロード）か新しい形式（記述式）かを判定
            const isOldFormat = report.fileData && !report.content;
            
            html += `
                <div class="new-product-admin-card">
                    <div class="admin-card-header">
                        <div class="admin-card-title">${report.title}</div>
                        <div class="admin-card-meta">
                            <span>📅 作成: ${dateStr}</span>
                            ${updatedStr && updatedStr !== dateStr ? `<span>✏️ 更新: ${updatedStr}</span>` : ''}
                            ${isOldFormat ? '<span style="color:#f59e0b;">⚠️ 旧形式</span>' : ''}
                        </div>
                    </div>
                    <div class="admin-card-content">
                        ${isOldFormat 
                            ? `<p style="color:var(--text-muted);">このレポートはファイル形式です。記述式に変更するには削除して新規作成してください。<br>ファイル: ${report.fileName || '不明'} (${formatFileSize(report.fileSize) || '不明'})</p>`
                            : renderMarkdown(report.content)
                        }
                    </div>
                    <div class="admin-card-actions">
                        ${!isOldFormat ? `<button class="btn btn-sm btn-secondary" onclick="openEditTrendReportModal('${report.id}')">✏️ 編集</button>` : ''}
                        <button class="btn btn-sm btn-danger" onclick="deleteTrendReport('${report.id}')">🗑️ 削除</button>
                    </div>
                </div>
            `;
        });
    }

    html += `
            </div>
        </div>
    `;

    container.innerHTML = html;
}

function renderNewProductReportAdmin(container) {
    const reports = state.newProductReports || [];
    
    // 更新日時順にソート（新しい順）
    const sortedReports = [...reports].sort((a, b) => 
        new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)
    );

    let html = `
        <div class="new-product-admin-container">
            <div class="new-product-admin-header">
                <h3>🆕 週次インテリジェンス（マクロ環境）管理</h3>
                <p class="header-description">新商品の情報を登録・管理します。登録した内容は「発注・スケジュール情報」に表示されます。</p>
                <button class="btn btn-primary" onclick="openAddNewProductReportModal()">+ 週次インテリジェンス（マクロ環境）追加</button>
            </div>
            
            <div class="new-product-admin-list">
    `;

    if (sortedReports.length === 0) {
        html += '<p class="no-data-message">週次インテリジェンス（マクロ環境）がまだ登録されていません。<br>「+ 週次インテリジェンス（マクロ環境）追加」ボタンから追加してください。</p>';
    } else {
        sortedReports.forEach(report => {
            const createdDate = new Date(report.createdAt);
            const dateStr = `${createdDate.getFullYear()}/${createdDate.getMonth() + 1}/${createdDate.getDate()}`;
            const updatedDate = report.updatedAt ? new Date(report.updatedAt) : null;
            const updatedStr = updatedDate ? `${updatedDate.getFullYear()}/${updatedDate.getMonth() + 1}/${updatedDate.getDate()}` : null;
            
            html += `
                <div class="new-product-admin-card">
                    <div class="admin-card-header">
                        <div class="admin-card-title">${report.title}</div>
                        <div class="admin-card-meta">
                            <span>📅 作成: ${dateStr}</span>
                            ${updatedStr && updatedStr !== dateStr ? `<span>✏️ 更新: ${updatedStr}</span>` : ''}
                        </div>
                    </div>
                    <div class="admin-card-content">${renderMarkdown(report.content)}</div>
                    <div class="admin-card-actions">
                        <button class="btn btn-sm btn-secondary" onclick="openEditNewProductReportModal('${report.id}')">✏️ 編集</button>
                        <button class="btn btn-sm btn-danger" onclick="deleteNewProductReport('${report.id}')">🗑️ 削除</button>
                    </div>
                </div>
            `;
        });
    }

    html += `
            </div>
        </div>
    `;

    container.innerHTML = html;
}

// 週次インテリジェンス（マクロ環境）を描画（フロント表示用）
function renderNewProductReport() {
    const container = document.getElementById('newProductReportSection');
    const content = document.getElementById('newProductContent');
    if (!container || !content) return;

    const reports = state.newProductReports || [];
    
    // 更新日時順にソート（新しい順）
    const sortedReports = [...reports].sort((a, b) => 
        new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)
    );

    let html = '';

    if (sortedReports.length === 0) {
        html += '<p class="no-report-message">週次インテリジェンス（マクロ環境）はまだありません。</p>';
    } else {
        html += '<div class="new-product-reports-list">';
        sortedReports.forEach(report => {
            const createdDate = new Date(report.createdAt);
            const dateStr = `${createdDate.getFullYear()}/${createdDate.getMonth() + 1}/${createdDate.getDate()}`;
            
            html += `
                <div class="new-product-report-card">
                    <div class="report-header">
                        <span class="report-title">${report.title}</span>
                        <span class="report-date">📅 ${dateStr}</span>
                    </div>
                    <div class="report-content">${renderMarkdown(report.content)}</div>
                    ${state.isAdmin ? `
                        <div class="report-actions">
                            <button class="btn btn-sm btn-secondary" onclick="openEditNewProductReportModal('${report.id}')">✏️ 編集</button>
                            <button class="btn btn-sm btn-danger" onclick="deleteNewProductReport('${report.id}')">🗑️ 削除</button>
                        </div>
                    ` : ''}
                </div>
            `;
        });
        html += '</div>';
    }

    content.innerHTML = html;

    // トグル機能の初期化
    initNewProductToggle();
}

// 週次インテリジェンス（マクロ環境）のトグル機能を初期化
function initNewProductToggle() {
    const container = document.getElementById('newProductReportSection');
    if (!container) return;

    const header = container.querySelector('.advisor-header');
    const toggle = document.getElementById('newProductToggle');
    const content = document.getElementById('newProductContent');

    if (header && toggle && content) {
        header.onclick = (e) => {
            e.stopPropagation();
            toggle.classList.toggle('collapsed');
            content.classList.toggle('collapsed');
            toggle.textContent = content.classList.contains('collapsed') ? '▼' : '▲';
        };
    }
}

// 週次インテリジェンス（マクロ環境）追加モーダルを開く
function openAddNewProductReportModal() {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay category-modal-overlay active';
    modal.innerHTML = `
        <div class="modal category-modal" style="max-width: 600px;">
            <div class="modal-header">
                <h2 class="modal-title">🆕 週次インテリジェンス（マクロ環境）追加</h2>
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            </div>
            <form class="modal-body" onsubmit="submitNewProductReport(event, this)">
                <div class="form-group">
                    <label>タイトル <span class="required">*</span></label>
                    <input type="text" name="title" placeholder="例: 2026年1月 新商品情報" required>
                </div>
                <div class="form-group markdown-form-group">
                    <label>内容 <span class="required">*</span></label>
                    <div class="preview-tabs">
                        <button type="button" class="preview-tab active" data-mode="edit" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'edit')">✏️ 編集</button>
                        <button type="button" class="preview-tab" data-mode="preview" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'preview')">👁️ プレビュー</button>
                    </div>
                    <textarea name="content" rows="10" placeholder="新商品の情報を入力してください（Markdown対応）..." required></textarea>
                </div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">キャンセル</button>
                    <button type="submit" class="btn btn-primary">保存</button>
                </div>
            </form>
        </div>
    `;

    modal.onclick = (e) => {
        if (e.target === modal) modal.remove();
    };

    document.body.appendChild(modal);
}

// 週次インテリジェンス（マクロ環境）編集モーダルを開く
function openEditNewProductReportModal(reportId) {
    const report = state.newProductReports.find(r => r.id === reportId);
    if (!report) return;

    const modal = document.createElement('div');
    modal.className = 'modal-overlay category-modal-overlay active';
    modal.innerHTML = `
        <div class="modal category-modal" style="max-width: 600px;">
            <div class="modal-header">
                <h2 class="modal-title">🆕 週次インテリジェンス（マクロ環境）編集</h2>
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            </div>
            <form class="modal-body" onsubmit="submitNewProductReport(event, this, '${reportId}')">
                <div class="form-group">
                    <label>タイトル <span class="required">*</span></label>
                    <input type="text" name="title" value="${report.title}" required>
                </div>
                <div class="form-group markdown-form-group">
                    <label>内容 <span class="required">*</span></label>
                    <div class="preview-tabs">
                        <button type="button" class="preview-tab active" data-mode="edit" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'edit')">✏️ 編集</button>
                        <button type="button" class="preview-tab" data-mode="preview" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'preview')">👁️ プレビュー</button>
                    </div>
                    <textarea name="content" rows="10" required>${report.content}</textarea>
                </div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">キャンセル</button>
                    <button type="submit" class="btn btn-primary">保存</button>
                </div>
            </form>
        </div>
    `;

    modal.onclick = (e) => {
        if (e.target === modal) modal.remove();
    };

    document.body.appendChild(modal);
}

// 週次インテリジェンス（マクロ環境）送信
function submitNewProductReport(event, form, reportId = null) {
    event.preventDefault();
    const formData = new FormData(form);
    const title = formData.get('title');
    const content = formData.get('content');
    
    if (reportId) {
        // 編集
        const report = state.newProductReports.find(r => r.id === reportId);
        if (report) {
            report.title = title;
            report.content = content;
            report.updatedAt = new Date().toISOString();
        }
        trackUsage('edit_new_product', '管理者');
    } else {
        // 新規追加
        const newReport = {
            id: 'report-' + Date.now(),
            title,
            content,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        state.newProductReports.push(newReport);
        trackUsage('add_new_product', '管理者');
    }
    
    saveToFirebase('newProductReports', state.newProductReports);
    form.closest('.modal-overlay').remove();
    renderNewProductReport();
}

// 週次インテリジェンス（マクロ環境）削除
function deleteNewProductReport(reportId) {
    if (!confirm('このレポートを削除しますか？')) return;
    
    state.newProductReports = state.newProductReports.filter(r => r.id !== reportId);
    saveToFirebase('newProductReports', state.newProductReports);
    trackUsage('delete_new_product', '管理者');
    renderNewProductReport();
}

// ========================================
// 新規商品調査レポート
// ========================================

// 新規商品調査レポートのカテゴリ定義
const PRODUCT_RESEARCH_CATEGORIES = [
    { id: 'rice_bento', name: '米飯・弁当・おにぎり', icon: '🍙' },
    { id: 'sandwich_bread', name: 'サンドイッチ・調理パン', icon: '🥪' },
    { id: 'daily_deli', name: 'デイリー惣菜・デリカ', icon: '🍳' },
    { id: 'daily_sweets', name: 'デイリースイーツ', icon: '🍰' },
    { id: 'yogurt_dairy', name: 'ヨーグルト・乳製品・チルド飲料', icon: '🥛' },
    { id: 'ice_frozen', name: 'アイス・フローズン', icon: '🍨' },
    { id: 'alcohol', name: 'アルコール', icon: '🍺' },
    { id: 'soft_drink', name: 'ソフトドリンク', icon: '🥤' },
    { id: 'cup_noodle', name: 'カップ麺・即席食品', icon: '🍜' },
    { id: 'snack', name: '菓子・スナック', icon: '🍫' },
    { id: 'processed_food', name: '加工食品・調味料', icon: '🫙' },
    { id: 'daily_goods', name: '日用品・雑貨・季節品', icon: '🧴' },
    { id: 'special_order', name: '特別発注品', icon: '⭐' }
];

// 新規商品調査レポート管理画面
function renderProductResearchAdmin(container) {
    const reports = state.productResearchReports || [];

    const sortedReports = [...reports].sort((a, b) =>
        new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)
    );

    let html = `
        <div class="new-product-admin-container">
            <div class="new-product-admin-header">
                <h3>🔍 新規商品調査レポート管理</h3>
                <p class="header-description">新規商品の調査レポートを登録・管理します。登録した内容は「レポート」セクションに表示されます。</p>
                <button class="btn btn-primary" onclick="openAddProductResearchModal()">+ 新規商品調査レポート追加</button>
            </div>

            <div class="new-product-admin-list">
    `;

    if (sortedReports.length === 0) {
        html += '<p class="no-data-message">新規商品調査レポートがまだ登録されていません。<br>「+ 新規商品調査レポート追加」ボタンから追加してください。</p>';
    } else {
        sortedReports.forEach(report => {
            const createdDate = new Date(report.createdAt);
            const dateStr = `${createdDate.getFullYear()}/${createdDate.getMonth() + 1}/${createdDate.getDate()}`;
            const updatedDate = report.updatedAt ? new Date(report.updatedAt) : null;
            const updatedStr = updatedDate ? `${updatedDate.getFullYear()}/${updatedDate.getMonth() + 1}/${updatedDate.getDate()}` : null;

            html += `
                <div class="new-product-admin-card">
                    <div class="admin-card-header">
                        <div class="admin-card-title">${report.title}</div>
                        <div class="admin-card-meta">
                            <span>📅 作成: ${dateStr}</span>
                            ${updatedStr && updatedStr !== dateStr ? `<span>✏️ 更新: ${updatedStr}</span>` : ''}
                        </div>
                    </div>
                    ${(() => {
                        const cats = report.categories ? (Array.isArray(report.categories) ? report.categories : Object.values(report.categories)) : [];
                        if (cats.length > 0) {
                            return `<div class="research-category-tags" style="margin: 8px 16px;">
                                ${cats.map(catId => {
                                    const cat = PRODUCT_RESEARCH_CATEGORIES.find(c => c.id === catId);
                                    return cat ? `<span class="research-category-tag">${cat.icon} ${cat.name}</span>` : '';
                                }).join('')}
                            </div>`;
                        }
                        return `<div class="research-category-tags" style="margin: 8px 16px;">
                            <span class="research-category-tag" style="background: rgba(156,163,175,0.2); color: var(--text-secondary);">⚠️ カテゴリ未設定</span>
                            <button class="btn btn-sm" style="font-size: 0.7rem; padding: 2px 8px; margin-left: 4px;" onclick="openEditProductResearchModal('${report.id}')">設定する</button>
                        </div>`;
                    })()}
                    <div class="admin-card-content">${renderMarkdown(report.content)}</div>
                    <div class="admin-card-actions">
                        <button class="btn btn-sm btn-secondary" onclick="openEditProductResearchModal('${report.id}')">✏️ 編集</button>
                        <button class="btn btn-sm btn-danger" onclick="deleteProductResearch('${report.id}')">🗑️ 削除</button>
                    </div>
                </div>
            `;
        });
    }

    html += `
            </div>
        </div>
    `;

    container.innerHTML = html;
}

// 新規商品調査レポートを描画（フロント表示用）
function renderProductResearch() {
    const container = document.getElementById('productResearchSection');
    const content = document.getElementById('productResearchContent');
    if (!container || !content) return;

    const reports = state.productResearchReports || [];

    const sortedReports = [...reports].sort((a, b) =>
        new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)
    );

    const filteredReports = sortedReports;

    let html = '';

    // レポート件数表示（複数レポートがある場合）
    if (sortedReports.length > 1) {
        html += `<div style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 12px;">📊 ${sortedReports.length}件のレポート</div>`;
    }

    if (filteredReports.length === 0) {
        if (sortedReports.length === 0) {
            html += '<p class="no-report-message">新規商品調査レポートはまだありません。</p>';
        } else {
            html += '<p class="no-report-message">このカテゴリーのレポートはありません。</p>';
        }
    } else {
        html += '<div class="product-research-reports-list">';
        filteredReports.forEach((report, reportIdx) => {
            const createdDate = new Date(report.createdAt);
            const dateStr = `${createdDate.getFullYear()}/${createdDate.getMonth() + 1}/${createdDate.getDate()}`;

            // Markdownコンテンツから### 見出しでセクション分割
            const sections = extractReportSections(report.content);
            const reportId = `report-${reportIdx}`;

            // 商品名リストを抽出（H4見出し）
            const productNames = extractProductNames(report.content);

            // セクションフィルターUI（H3見出しが2つ以上ある場合のみ表示）
            let sectionFilterHtml = '';
            if (sections.length >= 2 || productNames.length > 0) {
                sectionFilterHtml = `
                    <div class="report-section-filter" id="${reportId}-filter">
                        ${sections.length >= 2 ? `
                            <button class="section-chip active" onclick="filterReportSection('${reportId}', 'all', this)">📋 全体</button>
                            ${sections.map((sec, i) => `<button class="section-chip" onclick="filterReportSection('${reportId}', '${i}', this)">${sec.title}</button>`).join('')}
                        ` : ''}
                    </div>
                    ${productNames.length > 0 ? `
                        <div class="report-product-search" id="${reportId}-search">
                            <div class="product-search-input-wrap">
                                <span class="product-search-icon">🔍</span>
                                <input type="text" class="product-search-input" placeholder="商品名で検索..." oninput="searchProductInReport('${reportId}', this.value)" id="${reportId}-search-input">
                                <button class="product-search-clear" onclick="clearProductSearch('${reportId}')" style="display:none;" id="${reportId}-search-clear">✕</button>
                            </div>
                            <div class="product-search-results" id="${reportId}-search-results" style="display:none;"></div>
                        </div>
                    ` : ''}
                `;
            }

            // セクション分割されたHTMLを生成（全文parseはセクション分割しない場合のみ行う）
            let sectionContentHtml;
            if (sections.length >= 2) {
                sectionContentHtml = buildSectionedReportHtml(report.content, sections, reportId);
            } else {
                sectionContentHtml = renderMarkdown(report.content);
            }

            html += `
                <div class="product-research-card" id="${reportId}">
                    <div class="report-header">
                        <span class="report-title">${report.title}</span>
                        <span class="report-date">📅 ${dateStr}</span>
                    </div>
                    ${sectionFilterHtml}
                    <div class="report-content">${sectionContentHtml}</div>
                    ${state.isAdmin ? `
                        <div class="report-actions">
                            <button class="btn btn-sm btn-secondary" onclick="openEditProductResearchModal('${report.id}')">✏️ 編集</button>
                            <button class="btn btn-sm btn-danger" onclick="deleteProductResearch('${report.id}')">🗑️ 削除</button>
                        </div>
                    ` : ''}
                </div>
            `;
        });
        html += '</div>';
    }

    content.innerHTML = html;

    initProductResearchToggle();
}

// レポートのMarkdownコンテンツから### 見出しセクションを抽出
function extractReportSections(markdownContent) {
    const lines = markdownContent.split('\n');
    const sections = [];
    for (let i = 0; i < lines.length; i++) {
        const match = lines[i].match(/^### (.+)/);
        if (match) {
            sections.push({ title: match[1].trim(), lineIndex: i });
        }
    }
    return sections;
}

// セクション分割されたHTMLを生成
function buildSectionedReportHtml(markdownContent, sections, reportId) {
    const lines = markdownContent.split('\n');

    // セクション前のコンテンツ（概要サマリーなど）
    const preContent = lines.slice(0, sections[0].lineIndex).join('\n');
    let html = `<div class="report-section-block" data-report="${reportId}" data-section="pre">${renderMarkdown(preContent)}</div>`;

    // 各セクション
    sections.forEach((sec, i) => {
        const startLine = sec.lineIndex;
        const endLine = i + 1 < sections.length ? sections[i + 1].lineIndex : lines.length;
        const sectionContent = lines.slice(startLine, endLine).join('\n');
        html += `<div class="report-section-block" data-report="${reportId}" data-section="${i}">${renderMarkdown(sectionContent)}</div>`;
    });

    return html;
}

// レポート内セクションフィルター
function filterReportSection(reportId, sectionId, btn) {
    // ボタンのアクティブ状態を更新
    const filterContainer = document.getElementById(`${reportId}-filter`);
    if (filterContainer) {
        filterContainer.querySelectorAll('.section-chip').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
    }

    // セクションの表示/非表示を切り替え
    const blocks = document.querySelectorAll(`.report-section-block[data-report="${reportId}"]`);
    blocks.forEach(block => {
        if (sectionId === 'all') {
            block.style.display = '';
        } else {
            const blockSection = block.dataset.section;
            // 「pre」（概要部分）は常に表示、選択セクションのみ表示
            block.style.display = (blockSection === 'pre' || blockSection === sectionId) ? '' : 'none';
        }
    });

    // スクロール位置を調整（選択したセクションの先頭へ）
    if (sectionId !== 'all') {
        const targetBlock = document.querySelector(`.report-section-block[data-report="${reportId}"][data-section="${sectionId}"]`);
        if (targetBlock) {
            targetBlock.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }
}

// レポートのMarkdownコンテンツから#### 見出し（商品名）を抽出
function extractProductNames(markdownContent) {
    const lines = markdownContent.split('\n');
    const products = [];
    for (let i = 0; i < lines.length; i++) {
        const match = lines[i].match(/^#### (.+)/);
        if (match) {
            products.push(match[1].trim());
        }
    }
    return products;
}

// 商品名検索
function searchProductInReport(reportId, query) {
    const resultsContainer = document.getElementById(`${reportId}-search-results`);
    const clearBtn = document.getElementById(`${reportId}-search-clear`);
    if (!resultsContainer || !clearBtn) return;

    clearBtn.style.display = query ? '' : 'none';

    if (!query || query.length < 1) {
        resultsContainer.style.display = 'none';
        resultsContainer.innerHTML = '';
        // ハイライトを消す
        removeProductHighlights(reportId);
        return;
    }

    // レポート内のH4要素から検索
    const reportCard = document.getElementById(reportId);
    if (!reportCard) return;
    const h4Elements = reportCard.querySelectorAll('.report-content h4');
    const matches = [];

    h4Elements.forEach(h4 => {
        const text = h4.textContent;
        if (text.toLowerCase().includes(query.toLowerCase())) {
            matches.push({ text, element: h4 });
        }
    });

    if (matches.length === 0) {
        resultsContainer.style.display = 'block';
        resultsContainer.innerHTML = '<div class="product-search-no-result">該当する商品が見つかりません</div>';
    } else {
        resultsContainer.style.display = 'block';
        resultsContainer.innerHTML = matches.map((m, i) =>
            `<button class="product-search-result-item" onclick="jumpToProduct('${reportId}', ${i}, '${query.replace(/'/g, "\\'")}')">📦 ${m.text}</button>`
        ).join('');
    }
}

// 商品へジャンプ
function jumpToProduct(reportId, matchIndex, query) {
    const reportCard = document.getElementById(reportId);
    if (!reportCard) return;

    const h4Elements = reportCard.querySelectorAll('.report-content h4');
    const matches = [];
    h4Elements.forEach(h4 => {
        if (h4.textContent.toLowerCase().includes(query.toLowerCase())) {
            matches.push(h4);
        }
    });

    if (matchIndex >= matches.length) return;
    const target = matches[matchIndex];

    // まず全セクションを表示に戻す
    const blocks = document.querySelectorAll(`.report-section-block[data-report="${reportId}"]`);
    blocks.forEach(block => block.style.display = '');
    // セクションチップの「全体」をアクティブに
    const filterContainer = document.getElementById(`${reportId}-filter`);
    if (filterContainer) {
        filterContainer.querySelectorAll('.section-chip').forEach(b => b.classList.remove('active'));
        const allBtn = filterContainer.querySelector('.section-chip');
        if (allBtn) allBtn.classList.add('active');
    }

    // 前回のハイライトを消す
    removeProductHighlights(reportId);

    // ハイライトを付ける
    target.classList.add('product-highlight');
    // 親のセクションブロックもハイライト
    const parentBlock = target.closest('.report-section-block');
    if (parentBlock) parentBlock.classList.add('product-section-highlight');

    // スクロール
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });

    // 検索結果を閉じる
    const resultsContainer = document.getElementById(`${reportId}-search-results`);
    if (resultsContainer) resultsContainer.style.display = 'none';

    // 3秒後にハイライトを消す
    setTimeout(() => removeProductHighlights(reportId), 3000);
}

// ハイライト解除
function removeProductHighlights(reportId) {
    const reportCard = document.getElementById(reportId);
    if (!reportCard) return;
    reportCard.querySelectorAll('.product-highlight').forEach(el => el.classList.remove('product-highlight'));
    reportCard.querySelectorAll('.product-section-highlight').forEach(el => el.classList.remove('product-section-highlight'));
}

// 検索クリア
function clearProductSearch(reportId) {
    const input = document.getElementById(`${reportId}-search-input`);
    if (input) input.value = '';
    searchProductInReport(reportId, '');
}

// 新規商品調査レポートをカテゴリでフィルタリング
function filterProductResearch(categoryId) {
    state.productResearchFilter = categoryId;
    renderProductResearch();
}

// 新規商品調査レポートのトグル機能を初期化
function initProductResearchToggle() {
    const container = document.getElementById('productResearchSection');
    if (!container) return;

    const header = container.querySelector('.advisor-header');
    const toggle = document.getElementById('productResearchToggle');
    const content = document.getElementById('productResearchContent');

    if (header && toggle && content) {
        header.onclick = (e) => {
            e.stopPropagation();
            toggle.classList.toggle('collapsed');
            content.classList.toggle('collapsed');
            toggle.textContent = content.classList.contains('collapsed') ? '▼' : '▲';
        };
    }
}

// 新規商品調査レポート追加モーダルを開く
function openAddProductResearchModal() {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay category-modal-overlay active';
    modal.innerHTML = `
        <div class="modal category-modal" style="max-width: 600px;">
            <div class="modal-header">
                <h2 class="modal-title">🔍 新規商品調査レポート追加</h2>
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            </div>
            <form class="modal-body" onsubmit="submitProductResearch(event, this)">
                <div class="form-group">
                    <label>タイトル <span class="required">*</span></label>
                    <input type="text" name="title" placeholder="例: 2026年3月 新規商品調査レポート" required>
                </div>
                <div class="form-group">
                    <label>カテゴリー <span class="required">*</span></label>
                    <div class="product-research-category-checkboxes">
                        ${PRODUCT_RESEARCH_CATEGORIES.map(cat => `
                            <label class="category-checkbox-label">
                                <input type="checkbox" name="categories" value="${cat.id}">
                                <span>${cat.icon} ${cat.name}</span>
                            </label>
                        `).join('')}
                    </div>
                </div>
                <div class="form-group markdown-form-group">
                    <label>内容 <span class="required">*</span></label>
                    <div class="preview-tabs">
                        <button type="button" class="preview-tab active" data-mode="edit" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'edit')">✏️ 編集</button>
                        <button type="button" class="preview-tab" data-mode="preview" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'preview')">👁️ プレビュー</button>
                    </div>
                    <textarea name="content" rows="10" placeholder="新規商品の調査内容を入力してください（Markdown対応）..." required></textarea>
                </div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">キャンセル</button>
                    <button type="submit" class="btn btn-primary">保存</button>
                </div>
            </form>
        </div>
    `;

    modal.onclick = (e) => {
        if (e.target === modal) modal.remove();
    };

    document.body.appendChild(modal);
}

// 新規商品調査レポート編集モーダルを開く
function openEditProductResearchModal(reportId) {
    const report = state.productResearchReports.find(r => r.id === reportId);
    if (!report) return;

    const reportCategories = report.categories || [];

    const modal = document.createElement('div');
    modal.className = 'modal-overlay category-modal-overlay active';
    modal.innerHTML = `
        <div class="modal category-modal" style="max-width: 600px;">
            <div class="modal-header">
                <h2 class="modal-title">🔍 新規商品調査レポート編集</h2>
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            </div>
            <form class="modal-body" onsubmit="submitProductResearch(event, this, '${reportId}')">
                <div class="form-group">
                    <label>タイトル <span class="required">*</span></label>
                    <input type="text" name="title" value="${report.title}" required>
                </div>
                <div class="form-group">
                    <label>カテゴリー <span class="required">*</span></label>
                    <div class="product-research-category-checkboxes">
                        ${PRODUCT_RESEARCH_CATEGORIES.map(cat => `
                            <label class="category-checkbox-label">
                                <input type="checkbox" name="categories" value="${cat.id}" ${reportCategories.includes(cat.id) ? 'checked' : ''}>
                                <span>${cat.icon} ${cat.name}</span>
                            </label>
                        `).join('')}
                    </div>
                </div>
                <div class="form-group markdown-form-group">
                    <label>内容 <span class="required">*</span></label>
                    <div class="preview-tabs">
                        <button type="button" class="preview-tab active" data-mode="edit" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'edit')">✏️ 編集</button>
                        <button type="button" class="preview-tab" data-mode="preview" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'preview')">👁️ プレビュー</button>
                    </div>
                    <textarea name="content" rows="10" required>${report.content}</textarea>
                </div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">キャンセル</button>
                    <button type="submit" class="btn btn-primary">保存</button>
                </div>
            </form>
        </div>
    `;

    modal.onclick = (e) => {
        if (e.target === modal) modal.remove();
    };

    document.body.appendChild(modal);
}

// 新規商品調査レポート送信
function submitProductResearch(event, form, reportId = null) {
    event.preventDefault();
    const formData = new FormData(form);
    const title = formData.get('title');
    const content = formData.get('content');
    const categories = formData.getAll('categories');

    if (reportId) {
        const report = state.productResearchReports.find(r => r.id === reportId);
        if (report) {
            report.title = title;
            report.content = content;
            report.categories = categories;
            report.updatedAt = new Date().toISOString();
        }
        trackUsage('edit_product_research', '管理者');
    } else {
        const newReport = {
            id: 'research-' + Date.now(),
            title,
            content,
            categories,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        state.productResearchReports.push(newReport);
        trackUsage('add_product_research', '管理者');
    }

    saveToFirebase('productResearchReports', state.productResearchReports);
    form.closest('.modal-overlay').remove();
    renderProductResearch();
}

// 新規商品調査レポート削除
function deleteProductResearch(reportId) {
    if (!confirm('このレポートを削除しますか？')) return;

    state.productResearchReports = state.productResearchReports.filter(r => r.id !== reportId);
    saveToFirebase('productResearchReports', state.productResearchReports);
    trackUsage('delete_product_research', '管理者');
    renderProductResearch();
}

// ========================================
// 店舗スケジュール一覧
// ========================================

// 店舗スケジュール一覧を描画
function renderScheduleList() {
    const container = document.getElementById('scheduleListSection');
    const content = document.getElementById('scheduleListContent');
    if (!container || !content) return;

    // 現在表示中の週の日付範囲を取得
    const startDate = formatDate(state.currentWeekStart);
    const endDate = new Date(state.currentWeekStart);
    endDate.setDate(endDate.getDate() + 6);
    const endDateStr = formatDate(endDate);

    // 今週のイベントをフィルタリング
    const weekEvents = state.dailyEvents.filter(event => {
        const eventStart = event.startDate || event.date;
        const eventEnd = event.endDate || event.date;
        // イベント期間が今週の範囲と重なるかをチェック
        return eventEnd >= startDate && eventStart <= endDateStr;
    });

    // イベントがなければ非表示
    if (weekEvents.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'block';

    // イベントを開始日でソート
    weekEvents.sort((a, b) => {
        const dateA = a.startDate || a.date;
        const dateB = b.startDate || b.date;
        return dateA.localeCompare(dateB);
    });

    const icons = getEventTypeIcons();
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];

    let html = '<div class="schedule-list-grid">';

    weekEvents.forEach(event => {
        const icon = icons[event.type] || icons.other;
        const typeName = getEventTypeName(event.type);

        // 日付表示を作成
        const startDateObj = new Date(event.startDate || event.date);
        const endDateObj = new Date(event.endDate || event.date);

        let dateDisplay;
        if ((event.startDate || event.date) === (event.endDate || event.date)) {
            // 1日のみ
            dateDisplay = `${startDateObj.getMonth() + 1}/${startDateObj.getDate()}（${dayNames[startDateObj.getDay()]}）`;
        } else {
            // 期間
            dateDisplay = `${startDateObj.getMonth() + 1}/${startDateObj.getDate()}（${dayNames[startDateObj.getDay()]}）〜 ${endDateObj.getMonth() + 1}/${endDateObj.getDate()}（${dayNames[endDateObj.getDay()]}）`;
        }

        html += `
            <div class="schedule-list-item" data-type="${event.type}">
                <div class="schedule-item-icon">${icon}</div>
                <div class="schedule-item-body">
                    <div class="schedule-item-date">${dateDisplay}</div>
                    <div class="schedule-item-title">
                        ${event.title}
                        <span class="schedule-item-type">${typeName}</span>
                    </div>
                    ${event.description ? `<div class="schedule-item-description">${event.description.replace(/\n/g, '<br>')}</div>` : ''}
                </div>
            </div>
        `;
    });

    html += '</div>';
    content.innerHTML = html;

    // トグル機能の初期化
    initScheduleToggle();
}

// 店舗スケジュール一覧のトグル機能を初期化
function initScheduleToggle() {
    const container = document.getElementById('scheduleListSection');
    if (!container) return;

    const header = container.querySelector('.advisor-header');
    const toggle = document.getElementById('scheduleToggle');
    const content = document.getElementById('scheduleListContent');

    if (header && toggle && content) {
        header.onclick = () => {
            toggle.classList.toggle('collapsed');
            content.classList.toggle('collapsed');
        };
    }
}

// 非デイリーアドバイスを追加
function addNonDailyAdvice(data) {
    const advice = {
        id: Date.now().toString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        ...data
    };
    state.nonDailyAdvice.push(advice);
    saveToFirebase('nonDailyAdvice', state.nonDailyAdvice);
    trackUsage('add_non_daily', '管理者');
}

// 非デイリーアドバイスを更新
function updateNonDailyAdvice(id, data) {
    const index = state.nonDailyAdvice.findIndex(a => a.id === id);
    if (index >= 0) {
        state.nonDailyAdvice[index] = {
            ...state.nonDailyAdvice[index],
            ...data,
            updatedAt: new Date().toISOString()
        };
        saveToFirebase('nonDailyAdvice', state.nonDailyAdvice);
        trackUsage('edit_non_daily', '管理者');
    }
}

// 非デイリーアドバイスを削除
function deleteNonDailyAdvice(id) {
    if (confirm('このアドバイスを削除しますか？')) {
        state.nonDailyAdvice = state.nonDailyAdvice.filter(a => a.id !== id);
        
        // Firebaseに保存（空の場合はnullで明示的にクリア）
        if (state.nonDailyAdvice.length === 0) {
            database.ref('nonDailyAdvice').set(null);
        } else {
            saveToFirebase('nonDailyAdvice', state.nonDailyAdvice);
        }
        
        trackUsage('delete_non_daily', '管理者');
        
        // 一般ユーザー向け画面を更新
        renderNonDailyAdvisor();
        
        // 管理者パネルを確実に更新
        if (state.isAdmin && state.activeAdminTab === 'nonDailyAdvice') {
            const container = document.getElementById('adminContent');
            if (container) {
                renderNonDailyAdminPanel(container);
            }
        }
    }
}

// 非デイリーアドバイス編集（プロンプト使用）
function editNonDailyAdvice(id) {
    const advice = state.nonDailyAdvice.find(a => a.id === id);
    if (!advice) return;

    const newTitle = prompt('タイトルを入力:', advice.title);
    if (newTitle === null) return;

    const newContent = prompt('内容を入力:', advice.content);
    if (newContent === null) return;

    updateNonDailyAdvice(id, { title: newTitle, content: newContent });
    renderNonDailyAdvisor();
    if (state.isAdmin) renderAdminPanel();
}

// 管理者パネル用: 非デイリーアドバイス一覧を表示
function renderNonDailyAdminPanel(container) {
    let html = `
        <div class="daily-events-header">
            <h3>📈 非デイリー発注参考情報管理</h3>
            <button class="btn btn-primary btn-sm" onclick="openNonDailyAdviceForm()">+ 参考情報追加</button>
        </div>
    `;

    if (state.nonDailyAdvice.length === 0) {
        html += '<p class="no-events-message">アドバイスはありません</p>';
    } else {
        html += '<div class="daily-events-list">';
        const sorted = [...state.nonDailyAdvice].sort((a, b) =>
            new Date(b.updatedAt) - new Date(a.updatedAt)
        );
        sorted.forEach(advice => {
            const category = NON_DAILY_CATEGORIES[advice.category] || NON_DAILY_CATEGORIES.other;
            const updatedDate = new Date(advice.updatedAt);
            const dateStr = `${updatedDate.getFullYear()}/${updatedDate.getMonth() + 1}/${updatedDate.getDate()}`;
            html += `
                <div class="daily-event-card">
                    <div class="event-info">
                        <div class="event-header">
                            <span class="event-type-icon">${category.icon}</span>
                            <span class="event-title">${advice.title}</span>
                            <span class="event-date">${dateStr}</span>
                        </div>
                        <div class="event-description">${advice.content.substring(0, 100)}${advice.content.length > 100 ? '...' : ''}</div>
                        ${advice.source ? `<p style="font-size:0.8rem;color:var(--text-muted);margin-top:4px;">情報源: ${advice.source}</p>` : ''}
                    </div>
                    <div class="event-actions">
                        <button class="btn btn-sm btn-secondary" onclick="openNonDailyAdviceForm('${advice.id}')">編集</button>
                        <button class="btn btn-sm btn-danger" onclick="deleteNonDailyAdvice('${advice.id}')">削除</button>
                    </div>
                </div>
            `;
        });
        html += '</div>';
    }

    container.innerHTML = html;
}

// 非デイリーアドバイス入力フォームを開く
function openNonDailyAdviceForm(editId = null, defaultCategory = '') {
    const advice = editId ? state.nonDailyAdvice.find(a => a.id === editId) : null;
    const isEdit = !!advice;

    const categoryOptions = Object.entries(NON_DAILY_CATEGORIES)
        .map(([key, val]) => `<option value="${key}" ${advice?.category === key || (!advice && defaultCategory === key) ? 'selected' : ''}>${val.icon} ${val.name}</option>`)
        .join('');

    const formHtml = `
        <div class="modal-overlay active" id="nonDailyFormOverlay" onclick="if(event.target===this)closeNonDailyAdviceForm()">
            <div class="modal modal-lg">
                <div class="modal-header">
                    <h2 class="modal-title">📈 ${isEdit ? '参考情報編集' : '参考情報追加'}</h2>
                    <button class="modal-close" onclick="closeNonDailyAdviceForm()">×</button>
                </div>
                <form id="nonDailyAdviceForm" class="modal-body" onsubmit="submitNonDailyAdviceForm(event, '${editId || ''}')">
                    <div class="form-group">
                        <label for="ndCategory">カテゴリ</label>
                        <select id="ndCategory" required>${categoryOptions}</select>
                    </div>
                    <div class="form-group">
                        <label for="ndTitle">タイトル</label>
                        <input type="text" id="ndTitle" placeholder="例：話題のポテトチップス新商品" value="${advice?.title || ''}" required>
                    </div>
                    <div class="form-group">
                        <label for="ndContent">内容</label>
                        <textarea id="ndContent" class="non-daily-content-textarea" placeholder="例：SNSで話題のXX味が人気。売り場での目立つ陳列を推奨。" rows="10" required>${advice?.content || ''}</textarea>
                    </div>
                    <div class="form-group">
                        <label for="ndSource">情報源（任意）</label>
                        <input type="text" id="ndSource" placeholder="例：ChatGPT / X / Instagram" value="${advice?.source || ''}">
                    </div>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-secondary" onclick="closeNonDailyAdviceForm()">キャンセル</button>
                        <button type="submit" class="btn btn-primary">${isEdit ? '保存' : '追加'}</button>
                    </div>
                </form>
            </div>
        </div>
    `;

    // フォームを追加
    const div = document.createElement('div');
    div.id = 'nonDailyFormContainer';
    div.innerHTML = formHtml;
    document.body.appendChild(div);
}

// カテゴリを指定して非デイリーアドバイスフォームを開く
function openNonDailyAdviceFormWithCategory(category) {
    openNonDailyAdviceForm(null, category);
}

// 非デイリーアドバイスフォームを閉じる
function closeNonDailyAdviceForm() {
    const container = document.getElementById('nonDailyFormContainer');
    if (container) container.remove();
}

// 非デイリーアドバイスフォームを送信
function submitNonDailyAdviceForm(event, editId) {
    event.preventDefault();

    const data = {
        category: document.getElementById('ndCategory').value,
        title: document.getElementById('ndTitle').value,
        content: document.getElementById('ndContent').value,
        source: document.getElementById('ndSource').value || null
    };

    if (editId) {
        updateNonDailyAdvice(editId, data);
    } else {
        addNonDailyAdvice(data);
    }

    closeNonDailyAdviceForm();
    renderNonDailyAdvisor();
    if (state.isAdmin) renderAdminPanel();
}

// イベントタイプでフィルタリング
function filterEventsByType(type) {
    state.eventTypeFilter = type;
    renderAdminPanel();
}

// 非デイリーアドバイスをカテゴリでフィルタリング
function filterNonDailyByCategory(category) {
    state.nonDailyFilter = category;
    renderNonDailyAdvisor();
}

// ========================================
// コンビニ3社 新商品ヒット予測レポート機能
// ========================================

// コンビニ3社 新商品ヒット予測レポートを描画
function renderTrendReports() {
    const section = document.getElementById('trendReportSection');
    const content = document.getElementById('trendReportContent');
    if (!section || !content) return;

    // 常にセクションを表示
    section.style.display = 'block';

    const reports = state.trendReports || [];
    
    // 更新日時順にソート（新しい順）
    const sortedReports = [...reports].sort((a, b) => 
        new Date(b.updatedAt || b.createdAt || b.uploadedAt) - new Date(a.updatedAt || a.createdAt || a.uploadedAt)
    );

    let html = '';

    if (sortedReports.length === 0) {
        html = '<div class="no-reports-message"><p>📭 現在、コンビニ3社 新商品ヒット予測レポートはありません</p></div>';
    } else {
        html = '<div class="trend-reports-list">';
        
        sortedReports.forEach(report => {
            const reportDate = new Date(report.updatedAt || report.createdAt || report.uploadedAt);
            const dateStr = `${reportDate.getFullYear()}/${reportDate.getMonth() + 1}/${reportDate.getDate()}`;
            const isNew = (new Date() - reportDate) < 7 * 24 * 60 * 60 * 1000;
            
            // 旧形式（ファイルアップロード）か新形式（記述式）かを判定
            const isOldFormat = report.fileData && !report.content;
            
            if (isOldFormat) {
                // 旧形式：ダウンロードボタン表示
                html += `
                    <div class="trend-report-item">
                        <div class="trend-report-info">
                            <div class="trend-report-title">
                                ${isNew ? '<span class="new-badge">NEW</span>' : ''}
                                📄 ${report.title}
                            </div>
                            <div class="trend-report-meta">
                                <span class="report-date">📅 ${dateStr}</span>
                                <span class="report-size">${formatFileSize(report.fileSize)}</span>
                            </div>
                        </div>
                        <div class="trend-report-actions">
                            <button class="btn btn-sm btn-primary" onclick="downloadTrendReport('${report.id}')">
                                📥 ダウンロード
                            </button>
                            ${state.isAdmin ? `
                            <button class="btn btn-sm btn-danger" onclick="deleteTrendReport('${report.id}')">
                                🗑️
                            </button>
                            ` : ''}
                        </div>
                    </div>
                `;
            } else {
                // 新形式：記述式表示
                html += `
                    <div class="trend-report-card">
                        <div class="report-header">
                            ${isNew ? '<span class="new-badge">NEW</span>' : ''}
                            <span class="report-title">${report.title}</span>
                            <span class="report-date">📅 ${dateStr}</span>
                        </div>
                        <div class="report-content">${renderMarkdown(report.content)}</div>
                        ${state.isAdmin ? `
                            <div class="report-actions">
                                <button class="btn btn-sm btn-secondary" onclick="openEditTrendReportModal('${report.id}')">✏️ 編集</button>
                                <button class="btn btn-sm btn-danger" onclick="deleteTrendReport('${report.id}')">🗑️ 削除</button>
                            </div>
                        ` : ''}
                    </div>
                `;
            }
        });

        html += '</div>';
    }

    // 管理者のみ追加ボタンを表示
    if (state.isAdmin) {
        html += `
            <div class="trend-report-upload-section">
                <button class="btn btn-primary" onclick="openAddTrendReportModal()">
                    + コンビニ3社 新商品ヒット予測レポート追加
                </button>
            </div>
        `;
    }

    content.innerHTML = html;
    initTrendReportToggle();
}

// トレンドレポートのトグル機能を初期化
function initTrendReportToggle() {
    const section = document.getElementById('trendReportSection');
    if (!section) return;

    const header = section.querySelector('.advisor-header');
    const content = section.querySelector('.advisor-content');
    const toggle = section.querySelector('.advisor-toggle');

    if (header && content && toggle) {
        header.onclick = (e) => {
            e.stopPropagation();
            content.classList.toggle('collapsed');
            toggle.classList.toggle('collapsed');
            toggle.textContent = content.classList.contains('collapsed') ? '▼' : '▲';
        };
    }
}

// ファイルサイズをフォーマット
function formatFileSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// レポートアップロードモーダルを開く
function openTrendReportUploadModal() {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay category-modal-overlay active';
    overlay.id = 'trendReportUploadOverlay';
    
    overlay.innerHTML = `
        <div class="modal category-modal" style="max-width: 450px;">
            <div class="modal-header">
                <h2 class="modal-title">📤 コンビニ3社 新商品ヒット予測レポートをアップロード</h2>
                <button class="modal-close" onclick="closeTrendReportUploadModal()">×</button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label>レポートタイトル</label>
                    <input type="text" id="trendReportTitle" class="form-control" 
                           placeholder="例: コンビニ3社 新商品ヒット予測レポート 2026年1月27日号" required>
                </div>
                
                <div class="form-group">
                    <label>ファイルを選択</label>
                    <div class="file-upload-area" id="fileUploadArea">
                        <input type="file" id="trendReportFile" accept=".docx,.doc,.pdf,.xlsx,.xls" 
                               style="display: none;" onchange="handleTrendReportFileSelect(event)">
                        <div class="file-upload-placeholder" onclick="document.getElementById('trendReportFile').click()">
                            <span class="upload-icon">📁</span>
                            <span class="upload-text">クリックしてファイルを選択</span>
                            <span class="upload-hint">対応形式: Word (.docx), PDF, Excel (.xlsx)</span>
                        </div>
                        <div class="file-selected-info" id="fileSelectedInfo" style="display: none;">
                            <span class="file-icon">📄</span>
                            <span class="file-name" id="selectedFileName"></span>
                            <span class="file-size" id="selectedFileSize"></span>
                            <button type="button" class="btn btn-xs btn-secondary" onclick="clearSelectedFile()">✕</button>
                        </div>
                    </div>
                </div>
                
                <div class="upload-progress" id="uploadProgress" style="display: none;">
                    <div class="progress-bar">
                        <div class="progress-fill" id="progressFill"></div>
                    </div>
                    <span class="progress-text" id="progressText">アップロード中...</span>
                </div>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" onclick="closeTrendReportUploadModal()">キャンセル</button>
                <button type="button" class="btn btn-primary" id="uploadTrendReportBtn" onclick="uploadTrendReport()" disabled>
                    📤 アップロード
                </button>
            </div>
        </div>
    `;
    
    document.body.appendChild(overlay);
}

// アップロードモーダルを閉じる
function closeTrendReportUploadModal() {
    const overlay = document.getElementById('trendReportUploadOverlay');
    if (overlay) overlay.remove();
    state.selectedTrendReportFile = null;
}

// ファイル選択時の処理
function handleTrendReportFileSelect(event) {
    const file = event.target.files[0];
    if (!file) return;
    
    // ファイルサイズチェック (5MB制限)
    if (file.size > 5 * 1024 * 1024) {
        alert('ファイルサイズは5MB以下にしてください。');
        return;
    }
    
    state.selectedTrendReportFile = file;
    
    // UI更新
    document.getElementById('fileUploadArea').querySelector('.file-upload-placeholder').style.display = 'none';
    document.getElementById('fileSelectedInfo').style.display = 'flex';
    document.getElementById('selectedFileName').textContent = file.name;
    document.getElementById('selectedFileSize').textContent = formatFileSize(file.size);
    document.getElementById('uploadTrendReportBtn').disabled = false;
    
    // タイトルが空なら自動設定
    const titleInput = document.getElementById('trendReportTitle');
    if (!titleInput.value) {
        const today = new Date();
        titleInput.value = `コンビニ3社 新商品ヒット予測レポート ${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日号`;
    }
}

// 選択したファイルをクリア
function clearSelectedFile() {
    state.selectedTrendReportFile = null;
    document.getElementById('trendReportFile').value = '';
    document.getElementById('fileUploadArea').querySelector('.file-upload-placeholder').style.display = 'flex';
    document.getElementById('fileSelectedInfo').style.display = 'none';
    document.getElementById('uploadTrendReportBtn').disabled = true;
}

// レポートをアップロード
async function uploadTrendReport() {
    const title = document.getElementById('trendReportTitle').value.trim();
    const file = state.selectedTrendReportFile;
    
    if (!title || !file) {
        alert('タイトルとファイルを入力してください。');
        return;
    }
    
    // プログレス表示
    document.getElementById('uploadProgress').style.display = 'block';
    document.getElementById('uploadTrendReportBtn').disabled = true;
    
    try {
        // ファイルをBase64に変換
        const base64Data = await fileToBase64(file);
        
        const report = {
            id: Date.now().toString(),
            title: title,
            fileName: file.name,
            fileType: file.type || getFileTypeFromName(file.name),
            fileSize: file.size,
            fileData: base64Data,
            uploadedAt: new Date().toISOString(),
            uploadedBy: '管理者'
        };
        
        state.trendReports.push(report);
        
        // 1ヶ月より古いレポートを削除
        const oneMonthAgo = new Date();
        oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
        state.trendReports = state.trendReports.filter(r => new Date(r.uploadedAt) >= oneMonthAgo);
        
        saveToFirebase('trendReports', state.trendReports);
        
        document.getElementById('progressFill').style.width = '100%';
        document.getElementById('progressText').textContent = 'アップロード完了！';
        
        setTimeout(() => {
            closeTrendReportUploadModal();
            renderTrendReports();
            showToast('レポートをアップロードしました。');
        }, 500);
        
    } catch (error) {
        console.error('Upload error:', error);
        alert('アップロードに失敗しました。ファイルサイズを確認してください。');
        document.getElementById('uploadProgress').style.display = 'none';
        document.getElementById('uploadTrendReportBtn').disabled = false;
    }
}

// ファイルをBase64に変換
function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

// ファイル名から拡張子でタイプを取得
function getFileTypeFromName(fileName) {
    const ext = fileName.split('.').pop().toLowerCase();
    const types = {
        'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'doc': 'application/msword',
        'pdf': 'application/pdf',
        'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'xls': 'application/vnd.ms-excel'
    };
    return types[ext] || 'application/octet-stream';
}

// レポートをダウンロード
function downloadTrendReport(reportId) {
    const report = state.trendReports.find(r => r.id === reportId);
    if (!report) {
        alert('レポートが見つかりません。');
        return;
    }
    
    try {
        // Base64データからBlobを作成
        const byteCharacters = atob(report.fileData.split(',')[1]);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: report.fileType });
        
        // ダウンロードリンクを作成
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = report.fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    } catch (error) {
        console.error('Download error:', error);
        alert('ダウンロードに失敗しました。');
    }
}

// レポートを削除
function deleteTrendReport(reportId) {
    if (!confirm('このレポートを削除しますか？')) return;
    
    state.trendReports = state.trendReports.filter(r => r.id !== reportId);
    saveToFirebase('trendReports', state.trendReports);
    trackUsage('delete_trend_report', '管理者');
    renderTrendReports();
}

// コンビニ3社 新商品ヒット予測レポート追加モーダル（記述式）
function openAddTrendReportModal() {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay category-modal-overlay active';
    modal.innerHTML = `
        <div class="modal category-modal" style="max-width: 600px;">
            <div class="modal-header">
                <h2 class="modal-title">📊 コンビニ3社 新商品ヒット予測レポート追加</h2>
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            </div>
            <form class="modal-body" onsubmit="submitTrendReport(event, this)">
                <div class="form-group">
                    <label>タイトル <span class="required">*</span></label>
                    <input type="text" name="title" placeholder="例: コンビニ3社 新商品ヒット予測レポート 2026年1月27日号" required>
                </div>
                <div class="form-group markdown-form-group">
                    <label>内容 <span class="required">*</span></label>
                    <div class="preview-tabs">
                        <button type="button" class="preview-tab active" data-mode="edit" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'edit')">✏️ 編集</button>
                        <button type="button" class="preview-tab" data-mode="preview" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'preview')">👁️ プレビュー</button>
                    </div>
                    <textarea name="content" rows="15" placeholder="トレンド情報を入力してください（Markdown対応）..." required></textarea>
                </div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">キャンセル</button>
                    <button type="submit" class="btn btn-primary">保存</button>
                </div>
            </form>
        </div>
    `;

    modal.onclick = (e) => {
        if (e.target === modal) modal.remove();
    };

    document.body.appendChild(modal);
}

// コンビニ3社 新商品ヒット予測レポート編集モーダル（記述式）
function openEditTrendReportModal(reportId) {
    const report = state.trendReports.find(r => r.id === reportId);
    if (!report) return;

    // HTMLエスケープ関数
    const escapeHtml = (text) => {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    };

    const modal = document.createElement('div');
    modal.className = 'modal-overlay category-modal-overlay active';
    modal.innerHTML = `
        <div class="modal category-modal" style="max-width: 600px;">
            <div class="modal-header">
                <h2 class="modal-title">📊 コンビニ3社 新商品ヒット予測レポート編集</h2>
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            </div>
            <form class="modal-body" onsubmit="submitTrendReport(event, this, '${reportId}')">
                <div class="form-group">
                    <label>タイトル <span class="required">*</span></label>
                    <input type="text" name="title" value="${escapeHtml(report.title)}" required>
                </div>
                <div class="form-group markdown-form-group">
                    <label>内容 <span class="required">*</span></label>
                    <div class="preview-tabs">
                        <button type="button" class="preview-tab active" data-mode="edit" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'edit')">✏️ 編集</button>
                        <button type="button" class="preview-tab" data-mode="preview" onclick="toggleMarkdownPreview(this.closest('.markdown-form-group'), 'preview')">👁️ プレビュー</button>
                    </div>
                    <textarea name="content" rows="15" required>${escapeHtml(report.content || '')}</textarea>
                </div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">キャンセル</button>
                    <button type="submit" class="btn btn-primary">保存</button>
                </div>
            </form>
        </div>
    `;

    modal.onclick = (e) => {
        if (e.target === modal) modal.remove();
    };

    document.body.appendChild(modal);
}

// コンビニ3社 新商品ヒット予測レポート送信（記述式）
function submitTrendReport(event, form, reportId = null) {
    event.preventDefault();
    
    const title = form.title.value.trim();
    const content = form.content.value.trim();
    
    if (!title || !content) {
        alert('タイトルと内容を入力してください。');
        return;
    }
    
    if (reportId) {
        // 編集
        const index = state.trendReports.findIndex(r => r.id === reportId);
        if (index !== -1) {
            state.trendReports[index] = {
                ...state.trendReports[index],
                title,
                content,
                updatedAt: new Date().toISOString()
            };
        }
        trackUsage('edit_trend_report', '管理者');
    } else {
        // 新規追加
        const report = {
            id: Date.now().toString(),
            title,
            content,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        state.trendReports.push(report);
        trackUsage('add_trend_report', '管理者');
    }
    
    saveToFirebase('trendReports', state.trendReports);
    form.closest('.modal-overlay').remove();
    renderTrendReports();
    showToast(reportId ? 'レポートを更新しました。' : 'レポートを追加しました。');
}

// ========================================
// 発注アドバイス機能
// ========================================

// 発注担当者データ
const ORDER_STAFF = [
    { id: 1, name: '市原', role: 'マネージャー/日勤', categories: ['tobacco'] },
    { id: 2, name: '篠原', role: '社員/夕勤', categories: ['deli', 'ff', 'drink', 'pastry', 'frozenIce'] },
    { id: 3, name: '橋本', role: '社員/日勤', categories: ['supply', 'noodle', 'goods', 'frozen'] },
    { id: 4, name: '森下', role: 'スタッフ/日勤', categories: ['rice', 'sevenPDeli', 'deliOther', 'milk', 'frozen'] },
    { id: 5, name: '高橋', role: 'スタッフ/日勤', categories: ['bread'] },
    { id: 6, name: '萩', role: 'スタッフ/日勤', categories: ['processed'] },
    { id: 7, name: '小宮山', role: 'スタッフ/夕勤', categories: ['sweetsChoco'] },
    { id: 8, name: '加藤', role: 'スタッフ/日勤', categories: ['dessert', 'sweetsGummy'] },
    { id: 9, name: '中瀬', role: 'スタッフ/夕勤', categories: ['sweetsSnack'] },
];

// 発注カテゴリデータ
const ORDER_ADVICE_CATEGORIES = [
    { id: 'tobacco', name: 'タバコ', icon: '🚬', items: ['タバコ'], color: '#6B7280' },
    { id: 'noodle', name: '麺類その他', icon: '🍜', items: ['カップ麺(温)', '調理麺(冷)', 'スパゲティ', 'グラタンドリア', '焼きそば類'], color: '#EF4444' },
    { id: 'deli', name: 'デリカテッセン（サラダ、惣菜）', icon: '🥗', items: ['サラダ', '惣菜類'], color: '#22C55E' },
    { id: 'ff', name: 'FF（おでん、中華まん）', icon: '🍢', items: ['おでん', '中華まん', 'フランク'], color: '#F97316' },
    { id: 'drink', name: 'ドリンク類', icon: '🥤', items: ['ソフトドリンク', 'お茶', 'コーヒー'], color: '#3B82F6' },
    { id: 'milk', name: '牛乳乳飲料', icon: '🥛', items: ['牛乳', '乳飲料', 'コーヒー牛乳'], color: '#60A5FA' },
    { id: 'supply', name: '消耗品', icon: '🧻', items: ['消耗品'], color: '#9CA3AF' },
    { id: 'rice', name: '米飯', icon: '🍙', items: ['おにぎり', '寿司', '弁当', 'チルド弁当'], color: '#F59E0B' },
    { id: 'sevenPDeli', name: '7Pデリカ', icon: '🍱', items: ['7Pデリカ商品'], color: '#FBBF24' },
    { id: 'deliOther', name: 'デリテッセン（その他）', icon: '🥡', items: ['その他デリカ'], color: '#34D399' },
    { id: 'goods', name: '雑貨類', icon: '🛒', items: ['雑貨'], color: '#8B5CF6' },
    { id: 'frozen', name: 'フローズン（フライヤー、焼成パン）', icon: '🧊', items: ['フライヤー', '焼成パン'], color: '#06B6D4' },
    { id: 'frozenIce', name: 'フローズン（アイス、冷凍食品）', icon: '🍦', items: ['アイス', '冷凍食品'], color: '#0EA5E9' },
    { id: 'pastry', name: 'ペストリー', icon: '🥐', items: ['ドーナツ', 'パイ', 'デニッシュ'], color: '#D97706' },
    { id: 'bread', name: '調理パン', icon: '🥪', items: ['サンドイッチ', 'ロール類', 'ブリトー'], color: '#EAB308' },
    { id: 'processed', name: '加工食品（調味料類、珍味）', icon: '🫙', items: ['調味料', '珍味'], color: '#A855F7' },
    { id: 'sweetsChoco', name: 'お菓子（チョコレート、和菓子類）', icon: '🍫', items: ['チョコレート', '和菓子'], color: '#EC4899' },
    { id: 'dessert', name: 'デザート', icon: '🍰', items: ['チルド用生菓子', 'ヨーグルト', 'ゼリー類'], color: '#F472B6' },
    { id: 'sweetsGummy', name: 'お菓子（グミ、駄菓子、飴類）', icon: '🍬', items: ['グミ', '駄菓子', '飴類'], color: '#FB7185' },
    { id: 'sweetsSnack', name: 'お菓子（ポテトチップス、箱スナック、米菓）', icon: '🍿', items: ['ポテトチップス', '箱スナック', '米菓'], color: '#FDBA74' },
];

// 発注アドバイス用の状態管理を拡張
state.orderAdvice = {
    selectedStaffId: null,
    activeTab: 'advice',
    feedbackData: {},
};

// 発注対象日と締切を計算
function getOrderTargetInfo() {
    const now = new Date();
    const hour = now.getHours();
    const deadline = new Date(now);
    deadline.setHours(11, 0, 0, 0);
    
    let targetDate;
    let isBeforeDeadline;
    
    if (hour < 11) {
        targetDate = new Date(now);
        targetDate.setDate(targetDate.getDate() + 1);
        isBeforeDeadline = true;
    } else {
        targetDate = new Date(now);
        targetDate.setDate(targetDate.getDate() + 2);
        isBeforeDeadline = false;
        deadline.setDate(deadline.getDate() + 1);
    }
    
    const timeUntilDeadline = deadline - now;
    const hoursUntil = Math.floor(timeUntilDeadline / (1000 * 60 * 60));
    const minutesUntil = Math.floor((timeUntilDeadline % (1000 * 60 * 60)) / (1000 * 60));
    
    return {
        targetDate,
        targetDateStr: formatDate(targetDate),
        deadline,
        isBeforeDeadline,
        hoursUntil,
        minutesUntil,
        isUrgent: hoursUntil < 1 && isBeforeDeadline
    };
}

// カテゴリ別アドバイス生成
function generateOrderAdvice(categoryId, weather, targetDate) {
    const temp = weather ? (weather.tempMax + weather.tempMin) / 2 : 15;
    const weatherType = weather ? getWeatherInfo(weather.weatherCode).type : 'sunny';
    const dayOfWeek = targetDate.getDay();
    const dayOfMonth = targetDate.getDate();
    
    const advice = {
        categoryId,
        recommendations: [],
        warnings: [],
        confidence: 70,
    };

    switch (categoryId) {
        case 'rice':
            if (temp <= 10) {
                advice.recommendations.push({
                    text: '寒さで温かいご飯需要↑',
                    items: ['幕の内弁当', 'のり弁', '炊き込みご飯おにぎり'],
                    psychology: '体を温めたい欲求',
                });
            }
            if (temp >= 25) {
                advice.recommendations.push({
                    text: '暑さで塩分・さっぱり需要↑',
                    items: ['梅おにぎり', '塩むすび', '冷やし寿司'],
                    psychology: '汗で失った塩分を補いたい',
                });
            }
            if (dayOfWeek === 5 || dayOfWeek === 6) {
                advice.recommendations.push({
                    text: '週末は行楽需要↑',
                    items: ['おにぎりセット', '助六寿司', 'ファミリー弁当'],
                    psychology: 'お出かけ・ピクニック気分',
                });
            }
            if (weatherType === 'rainy') {
                advice.warnings.push({
                    text: '雨天で来客減少見込み',
                    suggestion: '発注控えめに（-15%目安）',
                });
            }
            advice.confidence = 78;
            break;

        case 'noodle':
            if (temp <= 10) {
                advice.recommendations.push({
                    text: '寒さで温かい麺↑↑',
                    items: ['カップうどん', 'カップラーメン', 'グラタン', 'ドリア'],
                    psychology: '体の芯から温まりたい',
                });
                advice.confidence = 85;
            }
            if (temp >= 25) {
                advice.recommendations.push({
                    text: '暑さで冷たい麺↑',
                    items: ['冷やし中華', '冷製パスタ', 'ざるそば'],
                    psychology: 'さっぱり・ひんやり食べたい',
                });
                advice.warnings.push({
                    text: 'カップ麺(温)は需要減',
                    suggestion: '通常より控えめに（-20%目安）',
                });
            }
            break;

        case 'ff':
            if (temp <= 10) {
                advice.recommendations.push({
                    text: '寒さでホットスナック需要↑↑',
                    items: ['肉まん', 'あんまん', 'おでん各種', 'フランク'],
                    psychology: '温かいものを手軽に食べたい',
                });
                advice.confidence = 88;
            }
            if (temp >= 25) {
                advice.warnings.push({
                    text: '暑さでホットスナック需要↓',
                    suggestion: '肉まん・おでん控えめに',
                });
                advice.confidence = 60;
            }
            break;

        case 'deli':
            if (dayOfWeek === 5) {
                advice.recommendations.push({
                    text: '金曜は惣菜需要↑',
                    items: ['唐揚げ', 'ポテトサラダ', 'おつまみ系'],
                    psychology: '仕事帰りに買って帰りたい',
                });
            }
            if (temp >= 25) {
                advice.recommendations.push({
                    text: '暑さでサラダ需要↑',
                    items: ['グリーンサラダ', '春雨サラダ', '冷しゃぶサラダ'],
                    psychology: 'さっぱりしたものが食べたい',
                });
            }
            break;

        case 'dessert':
            if (temp >= 25) {
                advice.recommendations.push({
                    text: '暑さで冷たいデザート↑↑',
                    items: ['ゼリー類', 'プリン', '杏仁豆腐', 'フルーツヨーグルト'],
                    psychology: 'ひんやり甘いもので癒されたい',
                });
                advice.confidence = 88;
            }
            if (dayOfWeek === 5 || dayOfWeek === 6) {
                advice.recommendations.push({
                    text: '週末ご褒美需要↑',
                    items: ['プレミアムスイーツ', '生菓子'],
                    psychology: '頑張った自分へのご褒美',
                });
            }
            break;

        case 'bread':
            if (dayOfWeek >= 1 && dayOfWeek <= 5) {
                advice.recommendations.push({
                    text: '平日朝の需要',
                    items: ['たまごサンド', 'ハムサンド', 'ツナロール'],
                    psychology: '手軽に朝食を済ませたい',
                });
            }
            if (temp <= 10) {
                advice.recommendations.push({
                    text: '寒い日はボリューム系↑',
                    items: ['カツサンド', 'ブリトー（ミート系）'],
                    psychology: 'しっかり食べて温まりたい',
                });
            }
            break;

        case 'milk':
            if (temp <= 10) {
                advice.recommendations.push({
                    text: '寒い日はホット需要↑',
                    items: ['ホットミルク用牛乳', 'ココア原料'],
                    psychology: '温かい飲み物で温まりたい',
                });
            }
            if (dayOfWeek === 0 || dayOfWeek === 6) {
                advice.recommendations.push({
                    text: '週末は家族需要↑',
                    items: ['大容量牛乳', 'ファミリーパック'],
                    psychology: '家族で消費、まとめ買い',
                });
            }
            break;

        case 'drink':
            if (temp >= 25) {
                advice.recommendations.push({
                    text: '暑さで冷たい飲料↑↑',
                    items: ['スポーツドリンク', 'お茶', '炭酸飲料'],
                    psychology: '水分補給・クールダウン',
                });
                advice.confidence = 90;
            }
            if (temp <= 10) {
                advice.recommendations.push({
                    text: '寒さでホット飲料↑',
                    items: ['ホットコーヒー', 'ホットお茶', 'スープ'],
                    psychology: '温かい飲み物で温まりたい',
                });
            }
            break;

        case 'sweetsChoco':
            if (temp <= 15) {
                advice.recommendations.push({
                    text: 'チョコレート需要↑',
                    items: ['板チョコ', 'チョコ菓子'],
                    psychology: '寒い時期はチョコが美味しい',
                });
            }
            if (temp >= 25) {
                advice.warnings.push({
                    text: '暑さでチョコ溶け注意',
                    suggestion: '在庫管理・陳列場所注意',
                });
            }
            break;

        case 'sweetsGummy':
            advice.recommendations.push({
                text: '通年安定需要',
                items: ['人気グミ', '定番駄菓子'],
                psychology: '手軽なおやつ需要',
            });
            if (dayOfWeek === 5 || dayOfWeek === 6) {
                advice.recommendations.push({
                    text: '週末はファミリー需要↑',
                    items: ['大袋グミ', 'バラエティパック'],
                    psychology: '子供のおやつ、まとめ買い',
                });
            }
            break;

        case 'sweetsSnack':
            advice.recommendations.push({
                text: '通年安定需要',
                items: ['定番ポテチ', '人気スナック'],
                psychology: '定番のおやつ需要',
            });
            if (dayOfWeek === 5 || dayOfWeek === 6) {
                advice.recommendations.push({
                    text: '週末パーティー需要↑',
                    items: ['大袋ポテチ', 'パーティーサイズ'],
                    psychology: '集まり・宴会用',
                });
            }
            break;

        case 'frozen':
            if (temp <= 10) {
                advice.recommendations.push({
                    text: '寒さでフライヤー商品↑',
                    items: ['コロッケ', 'から揚げ', 'ポテト'],
                    psychology: '温かい揚げ物で温まりたい',
                });
            }
            advice.recommendations.push({
                text: '焼成パン朝需要',
                items: ['クロワッサン', 'メロンパン'],
                psychology: '焼きたての香りで購買意欲↑',
            });
            break;

        case 'sevenPDeli':
            if (temp <= 10) {
                advice.recommendations.push({
                    text: '寒さでおでん・中華まん↑↑',
                    items: ['おでんセット', '肉まん', 'あんまん'],
                    psychology: '温かいものですぐ温まりたい',
                });
                advice.confidence = 90;
            }
            break;

        case 'tobacco':
            advice.recommendations.push({
                text: '定番銘柄を切らさない',
                items: ['人気銘柄TOP10', '新商品'],
                psychology: '指名買いが多い',
            });
            advice.confidence = 85;
            break;

        case 'supply':
        case 'goods':
        case 'processed':
            advice.recommendations.push({
                text: '通常発注でOK',
                items: [],
                psychology: '',
            });
            break;

        case 'deliOther':
            if (dayOfWeek === 5) {
                advice.recommendations.push({
                    text: '金曜はお惣菜需要↑',
                    items: ['おつまみ系惣菜'],
                    psychology: '週末前の買い足し',
                });
            }
            break;

        default:
            advice.recommendations.push({
                text: '通常発注でOK',
                items: [],
                psychology: '',
            });
            break;
    }

    if (dayOfMonth >= 23 && dayOfMonth <= 27) {
        advice.recommendations.push({
            text: '💰 給料日前後で消費意欲↑',
            items: ['プレミアム商品', '高単価商品'],
            psychology: '財布の紐が緩む',
        });
    }
    if (dayOfMonth >= 26 && dayOfMonth <= 31) {
        advice.warnings.push({
            text: '月末で節約志向',
            suggestion: '高単価商品控えめ、PB商品強化',
        });
    }

    return advice;
}

// 発注アドバイス画面を表示
function showOrderAdviceScreen() {
    // 利用追跡
    const staffName = state.orderAdvice.selectedStaffId ? 
        (state.employees.find(e => e.id === state.orderAdvice.selectedStaffId)?.name || '匿名') : '匿名';
    trackUsage('view_order_advice', staffName);
    
    const mainContent = document.querySelector('.app-container');
    const existingScreen = document.getElementById('orderAdviceScreen');
    if (existingScreen) {
        existingScreen.remove();
    }
    
    const screen = document.createElement('div');
    screen.id = 'orderAdviceScreen';
    screen.className = 'order-advice-screen';
    
    if (!state.orderAdvice.selectedStaffId) {
        screen.innerHTML = renderStaffSelection();
    } else {
        screen.innerHTML = renderAdviceScreen();
    }
    
    mainContent.appendChild(screen);
    startDeadlineTimer();
}

// 担当者選択画面をレンダリング
function renderStaffSelection() {
    let html = `
        <div class="order-advice-header">
            <h2>📦 発注アドバイス</h2>
            <button class="btn btn-secondary" onclick="closeOrderAdviceScreen()">✕ 閉じる</button>
        </div>
        <div class="staff-selection">
            <h3>担当者を選択してください</h3>
            <div class="staff-grid">
    `;
    
    ORDER_STAFF.forEach(staff => {
        const categories = staff.categories.map(catId => {
            const cat = ORDER_ADVICE_CATEGORIES.find(c => c.id === catId);
            return cat ? `<span class="staff-category-tag" style="background:${cat.color}">${cat.icon} ${cat.name}</span>` : '';
        }).join('');
        
        html += `
            <div class="staff-card" onclick="selectOrderStaff(${staff.id})">
                <div class="staff-card-header">
                    <span class="staff-name">${staff.name}</span>
                    <span class="staff-role">${staff.role}</span>
                </div>
                <div class="staff-categories">
                    ${categories}
                </div>
            </div>
        `;
    });
    
    html += `
            </div>
        </div>
    `;
    
    return html;
}

// 担当者を選択
function selectOrderStaff(staffId) {
    state.orderAdvice.selectedStaffId = staffId;
    showOrderAdviceScreen();
}

// アドバイス画面をレンダリング
function renderAdviceScreen() {
    const staff = ORDER_STAFF.find(s => s.id === state.orderAdvice.selectedStaffId);
    if (!staff) return '';
    
    const orderInfo = getOrderTargetInfo();
    const targetDateStr = orderInfo.targetDateStr;
    const weather = state.weatherData[targetDateStr];
    const targetDate = orderInfo.targetDate;
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    
    let html = `
        <div class="order-advice-header">
            <div class="header-left">
                <h2>📦 発注アドバイス</h2>
                <span class="current-staff">担当: ${staff.name}</span>
            </div>
            <div class="header-right">
                <button class="btn btn-secondary btn-sm" onclick="changeOrderStaff()">👤 担当者切替</button>
                <button class="btn btn-secondary" onclick="closeOrderAdviceScreen()">✕ 閉じる</button>
            </div>
        </div>
        
        <div class="order-info-bar">
            <div class="target-date">
                <span class="label">発注対象日:</span>
                <span class="date">${targetDate.getMonth() + 1}/${targetDate.getDate()}（${dayNames[targetDate.getDay()]}）</span>
                <span class="note">${orderInfo.isBeforeDeadline ? '翌日分' : '翌々日分'}</span>
            </div>
            <div class="deadline ${orderInfo.isUrgent ? 'urgent' : ''}">
                <span class="label">締切まで:</span>
                <span class="time" id="deadlineTimer">${orderInfo.hoursUntil}時間${orderInfo.minutesUntil}分</span>
            </div>
        </div>
    `;
    
    if (weather) {
        const weatherInfo = getWeatherInfo(weather.weatherCode);
        html += `
            <div class="weather-special-card">
                <div class="weather-section">
                    <span class="weather-icon-large">${weatherInfo.icon}</span>
                    <div class="weather-details">
                        <span class="weather-desc">${weatherInfo.desc}</span>
                        <span class="weather-temp">
                            <span class="temp-high">${weather.tempMax}°</span> / 
                            <span class="temp-low">${weather.tempMin}°</span>
                        </span>
                    </div>
                </div>
                <div class="special-day-section">
                    ${renderSpecialDayBadges(targetDate)}
                </div>
            </div>
        `;
    }
    
    html += `
        <div class="advice-tabs">
            <button class="advice-tab ${state.orderAdvice.activeTab === 'advice' ? 'active' : ''}" 
                    onclick="switchAdviceTab('advice')">📋 アドバイス</button>
            <button class="advice-tab ${state.orderAdvice.activeTab === 'feedback' ? 'active' : ''}" 
                    onclick="switchAdviceTab('feedback')">📝 フィードバック</button>
        </div>
    `;
    
    if (state.orderAdvice.activeTab === 'advice') {
        html += renderCategoryAdvice(staff, weather, targetDate);
    } else {
        html += renderFeedbackForm(staff, targetDateStr);
    }
    
    return html;
}

// 特別日バッジをレンダリング
function renderSpecialDayBadges(date) {
    const badges = [];
    const dayOfWeek = date.getDay();
    const dayOfMonth = date.getDate();
    
    if (dayOfWeek === 5) badges.push('<span class="special-badge friday">🎉 金曜日</span>');
    if (dayOfWeek === 6) badges.push('<span class="special-badge weekend">🌟 土曜日</span>');
    if (dayOfWeek === 0) badges.push('<span class="special-badge weekend">🌟 日曜日</span>');
    if (dayOfMonth >= 23 && dayOfMonth <= 27) badges.push('<span class="special-badge payday">💰 給料日前後</span>');
    if (dayOfMonth >= 26) badges.push('<span class="special-badge monthend">📅 月末</span>');
    
    return badges.length > 0 ? badges.join('') : '<span class="no-special">特別な日ではありません</span>';
}

// カテゴリ別アドバイスをレンダリング
function renderCategoryAdvice(staff, weather, targetDate) {
    let html = '<div class="category-advice-list">';
    
    staff.categories.forEach(catId => {
        const category = ORDER_ADVICE_CATEGORIES.find(c => c.id === catId);
        if (!category) return;
        
        const advice = generateOrderAdvice(catId, weather, targetDate);
        
        html += `
            <div class="category-advice-card" style="border-left-color: ${category.color}">
                <div class="card-header">
                    <span class="category-icon" style="background: ${category.color}">${category.icon}</span>
                    <span class="category-name">${category.name}</span>
                    <span class="confidence">信頼度: ${advice.confidence}%</span>
                </div>
        `;
        
        if (advice.recommendations.length > 0) {
            html += '<div class="recommendations">';
            advice.recommendations.forEach(rec => {
                html += `
                    <div class="recommendation-item">
                        <div class="rec-text">📈 ${rec.text}</div>
                        ${rec.psychology ? `<div class="rec-psychology">🧠 ${rec.psychology}</div>` : ''}
                        ${rec.items.length > 0 ? `
                            <div class="rec-items">
                                推奨: ${rec.items.map(item => `<span class="item-tag">${item}</span>`).join('')}
                            </div>
                        ` : ''}
                    </div>
                `;
            });
            html += '</div>';
        }
        
        if (advice.warnings.length > 0) {
            html += '<div class="warnings">';
            advice.warnings.forEach(warn => {
                html += `
                    <div class="warning-item">
                        <div class="warn-text">⚠️ ${warn.text}</div>
                        ${warn.suggestion ? `<div class="warn-suggestion">💡 ${warn.suggestion}</div>` : ''}
                    </div>
                `;
            });
            html += '</div>';
        }
        
        html += '</div>';
    });
    
    html += '</div>';
    return html;
}

// フィードバックフォームをレンダリング
function renderFeedbackForm(staff, targetDateStr) {
    let html = '<div class="feedback-form-container">';
    
    staff.categories.forEach(catId => {
        const category = ORDER_ADVICE_CATEGORIES.find(c => c.id === catId);
        if (!category) return;
        
        const feedbackKey = `${targetDateStr}-${catId}`;
        const existingFeedback = state.orderAdvice.feedbackData[feedbackKey] || {};
        
        html += `
            <div class="feedback-card" style="border-left-color: ${category.color}">
                <div class="card-header">
                    <span class="category-icon" style="background: ${category.color}">${category.icon}</span>
                    <span class="category-name">${category.name}</span>
                </div>
                
                <div class="feedback-fields">
                    <div class="field-group">
                        <label>的中度評価</label>
                        <div class="rating-buttons">
                            <button type="button" class="rating-btn ${existingFeedback.rating === 'excellent' ? 'selected' : ''}" 
                                    onclick="setFeedbackRating('${feedbackKey}', 'excellent')">◎ 的中</button>
                            <button type="button" class="rating-btn ${existingFeedback.rating === 'good' ? 'selected' : ''}" 
                                    onclick="setFeedbackRating('${feedbackKey}', 'good')">○ まあまあ</button>
                            <button type="button" class="rating-btn ${existingFeedback.rating === 'fair' ? 'selected' : ''}" 
                                    onclick="setFeedbackRating('${feedbackKey}', 'fair')">△ 普通</button>
                            <button type="button" class="rating-btn ${existingFeedback.rating === 'poor' ? 'selected' : ''}" 
                                    onclick="setFeedbackRating('${feedbackKey}', 'poor')">× 外れ</button>
                        </div>
                    </div>
                    
                    <div class="field-group">
                        <label>予想以上に売れたもの</label>
                        <input type="text" class="feedback-input" 
                               id="oversold-${feedbackKey}" 
                               value="${existingFeedback.oversold || ''}"
                               placeholder="例：おにぎり、サンドイッチ">
                    </div>
                    
                    <div class="field-group">
                        <label>予想より売れなかったもの</label>
                        <input type="text" class="feedback-input" 
                               id="undersold-${feedbackKey}" 
                               value="${existingFeedback.undersold || ''}"
                               placeholder="例：弁当類、デザート">
                    </div>
                    
                    <div class="field-group">
                        <label>気づいたこと・特記事項</label>
                        <textarea class="feedback-textarea" 
                                  id="notes-${feedbackKey}" 
                                  rows="2"
                                  placeholder="例：雨が予報より早く降り始めた">${existingFeedback.notes || ''}</textarea>
                    </div>
                    
                    <button class="btn btn-primary btn-sm" onclick="submitFeedback('${feedbackKey}', '${catId}', '${targetDateStr}')">
                        💾 保存
                    </button>
                </div>
            </div>
        `;
    });
    
    html += '</div>';
    return html;
}

// タブ切り替え
function switchAdviceTab(tab) {
    state.orderAdvice.activeTab = tab;
    showOrderAdviceScreen();
}

// 担当者切替
function changeOrderStaff() {
    state.orderAdvice.selectedStaffId = null;
    showOrderAdviceScreen();
}

// 発注アドバイス画面を閉じる
function closeOrderAdviceScreen() {
    const screen = document.getElementById('orderAdviceScreen');
    if (screen) {
        screen.remove();
    }
    stopDeadlineTimer();
}

// フィードバック評価を設定
function setFeedbackRating(feedbackKey, rating) {
    if (!state.orderAdvice.feedbackData[feedbackKey]) {
        state.orderAdvice.feedbackData[feedbackKey] = {};
    }
    state.orderAdvice.feedbackData[feedbackKey].rating = rating;
    
    const card = document.querySelector(`[onclick="setFeedbackRating('${feedbackKey}', '${rating}')"]`).closest('.feedback-card');
    card.querySelectorAll('.rating-btn').forEach(btn => btn.classList.remove('selected'));
    document.querySelector(`[onclick="setFeedbackRating('${feedbackKey}', '${rating}')"]`).classList.add('selected');
}

// フィードバック送信
function submitFeedback(feedbackKey, categoryId, date) {
    const feedback = {
        id: feedbackKey,
        categoryId,
        date,
        rating: state.orderAdvice.feedbackData[feedbackKey]?.rating || null,
        oversold: document.getElementById(`oversold-${feedbackKey}`)?.value || '',
        undersold: document.getElementById(`undersold-${feedbackKey}`)?.value || '',
        notes: document.getElementById(`notes-${feedbackKey}`)?.value || '',
        submittedAt: new Date().toISOString(),
        submittedBy: ORDER_STAFF.find(s => s.id === state.orderAdvice.selectedStaffId)?.name || '不明'
    };
    
    database.ref(`orderFeedback/${feedbackKey}`).set(feedback);
    state.orderAdvice.feedbackData[feedbackKey] = feedback;
    
    // 入力欄をクリア
    const oversoldInput = document.getElementById(`oversold-${feedbackKey}`);
    const undersoldInput = document.getElementById(`undersold-${feedbackKey}`);
    const notesInput = document.getElementById(`notes-${feedbackKey}`);
    if (oversoldInput) oversoldInput.value = '';
    if (undersoldInput) undersoldInput.value = '';
    if (notesInput) notesInput.value = '';
    
    // 評価ボタンの選択状態もリセット
    const card = document.querySelector(`#oversold-${feedbackKey}`)?.closest('.feedback-card');
    if (card) {
        card.querySelectorAll('.rating-btn').forEach(btn => btn.classList.remove('selected'));
    }
    
    // 状態もリセット
    delete state.orderAdvice.feedbackData[feedbackKey].rating;
    
    showToast('フィードバックを保存しました');
}

// 締切タイマー
let deadlineTimerInterval = null;

function startDeadlineTimer() {
    stopDeadlineTimer();
    updateDeadlineTimer();
    deadlineTimerInterval = setInterval(updateDeadlineTimer, 60000);
}

function stopDeadlineTimer() {
    if (deadlineTimerInterval) {
        clearInterval(deadlineTimerInterval);
        deadlineTimerInterval = null;
    }
}

function updateDeadlineTimer() {
    const timerEl = document.getElementById('deadlineTimer');
    if (!timerEl) return;
    
    const orderInfo = getOrderTargetInfo();
    timerEl.textContent = `${orderInfo.hoursUntil}時間${orderInfo.minutesUntil}分`;
    
    const deadlineEl = timerEl.closest('.deadline');
    if (deadlineEl) {
        if (orderInfo.isUrgent) {
            deadlineEl.classList.add('urgent');
        } else {
            deadlineEl.classList.remove('urgent');
        }
    }
}

// ========================================
// 商品分類管理機能
// ========================================

// 商品分類管理パネルをレンダリング
function renderProductCategoriesPanel(container) {
    const categories = state.productCategories || [];
    const selectedPmaId = state.selectedPmaId || null;
    const selectedPma = selectedPmaId ? categories.find(p => p.id === selectedPmaId) : null;
    
    container.innerHTML = `
        <div class="product-categories-container">
            <div class="product-categories-header">
                <h3>📂 商品分類管理</h3>
                <p class="header-description">PMA（大分類）と情報分類を管理します。ここで設定した内容が発注アドバイスに反映されます。</p>
            </div>
            
            <div class="product-categories-layout">
                <!-- 左側: PMA一覧 -->
                <div class="pma-sidebar">
                    <div class="pma-sidebar-header">
                        <span class="sidebar-title">PMA一覧</span>
                        <button class="btn btn-sm btn-primary" onclick="openAddPMAModal()">+ 追加</button>
                    </div>
                    <div class="pma-sidebar-list">
                        ${categories.length === 0 ? 
                            '<p class="no-data-message-small">PMAがありません</p>' : 
                            categories.map(pma => `
                                <div class="pma-sidebar-item ${selectedPmaId === pma.id ? 'active' : ''}" 
                                     onclick="selectPMA('${pma.id}')">
                                    <span class="pma-item-icon">${pma.icon || '📦'}</span>
                                    <span class="pma-item-name">${pma.name}</span>
                                    <span class="pma-item-count">${(pma.infoCategories || []).length}</span>
                                </div>
                            `).join('')
                        }
                    </div>
                </div>
                
                <!-- 右側: 選択されたPMAの詳細 -->
                <div class="pma-detail">
                    ${selectedPma ? renderPMADetail(selectedPma) : `
                        <div class="pma-detail-empty">
                            <p>👈 左のPMA一覧から選択してください</p>
                        </div>
                    `}
                </div>
            </div>
        </div>
    `;
}

// PMA選択
function selectPMA(pmaId) {
    state.selectedPmaId = pmaId;
    renderAdminPanel();
}

// PMA詳細をレンダリング
function renderPMADetail(pma) {
    const infoCategories = pma.infoCategories || [];
    
    return `
        <div class="pma-detail-header">
            <div class="pma-detail-title">
                <button class="btn btn-sm btn-secondary" onclick="deselectPMA()" style="margin-right: 12px;">← 戻る</button>
                <span class="pma-detail-icon">${pma.icon || '📦'}</span>
                <span class="pma-detail-name">${pma.name}</span>
            </div>
            <div class="pma-detail-actions">
                <button class="btn btn-sm btn-secondary" onclick="openEditPMAModal('${pma.id}')">✏️ 編集</button>
                <button class="btn btn-sm btn-danger" onclick="confirmDeletePMA('${pma.id}')">🗑️ 削除</button>
            </div>
        </div>
        
        <div class="info-categories-section">
            <div class="info-categories-header">
                <span class="section-label">情報分類</span>
                <button class="btn btn-sm btn-primary" onclick="openAddInfoCategoryModal('${pma.id}')">+ 情報分類追加</button>
            </div>
            
            <div class="info-categories-list">
                ${infoCategories.length === 0 ? 
                    '<p class="no-items-message">情報分類がありません。「+ 情報分類追加」ボタンから追加してください。</p>' :
                    infoCategories.map(info => renderInfoCategoryItem(pma.id, info)).join('')
                }
            </div>
        </div>
    `;
}

// 情報分類アイテムをレンダリング
function renderInfoCategoryItem(pmaId, info) {
    return `
        <div class="info-category-item" data-info-id="${info.id}">
            <div class="info-category-header">
                <span class="info-category-name">${info.name}</span>
                <div class="info-category-actions">
                    <button class="btn btn-xs btn-secondary" onclick="openEditInfoCategoryModal('${pmaId}', '${info.id}')">✏️</button>
                    <button class="btn btn-xs btn-danger" onclick="confirmDeleteInfoCategory('${pmaId}', '${info.id}')">🗑️</button>
                </div>
            </div>
        </div>
    `;
}

// PMA選択解除
function deselectPMA() {
    state.selectedPmaId = null;
    renderAdminPanel();
}

// PMA追加モーダルを開く
function openAddPMAModal() {
    const modal = createCategoryModal({
        title: '📦 PMA（大分類）追加',
        fields: [
            { name: 'name', label: 'PMA名', type: 'text', placeholder: '例: 米飯', required: true },
            { name: 'icon', label: 'アイコン', type: 'text', placeholder: '例: 🍙', maxLength: 2 }
        ],
        onSubmit: (data) => {
            addPMA(data);
        }
    });
    document.body.appendChild(modal);
}

// PMA編集モーダルを開く
function openEditPMAModal(pmaId) {
    const pma = state.productCategories.find(p => p.id === pmaId);
    if (!pma) return;
    
    const modal = createCategoryModal({
        title: '📦 PMA（大分類）編集',
        fields: [
            { name: 'name', label: 'PMA名', type: 'text', value: pma.name, required: true },
            { name: 'icon', label: 'アイコン', type: 'text', value: pma.icon || '', maxLength: 2 }
        ],
        onSubmit: (data) => {
            updatePMA(pmaId, data);
        }
    });
    document.body.appendChild(modal);
}

// 情報分類追加モーダルを開く
function openAddInfoCategoryModal(pmaId) {
    const modal = createCategoryModal({
        title: '📁 情報分類追加',
        fields: [
            { name: 'name', label: '情報分類名', type: 'text', placeholder: '例: おにぎり', required: true }
        ],
        onSubmit: (data) => {
            addInfoCategory(pmaId, data);
        }
    });
    document.body.appendChild(modal);
}

// 情報分類編集モーダルを開く
function openEditInfoCategoryModal(pmaId, infoId) {
    const pma = state.productCategories.find(p => p.id === pmaId);
    const info = pma?.infoCategories?.find(i => i.id === infoId);
    if (!info) return;
    
    const modal = createCategoryModal({
        title: '📁 情報分類編集',
        fields: [
            { name: 'name', label: '情報分類名', type: 'text', value: info.name, required: true }
        ],
        onSubmit: (data) => {
            updateInfoCategory(pmaId, infoId, data);
        }
    });
    document.body.appendChild(modal);
}

// カテゴリモーダルを作成（汎用）
function createCategoryModal({ title, fields, onSubmit }) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay category-modal-overlay active';
    
    const fieldsHtml = fields.map(f => `
        <div class="form-group">
            <label for="category-${f.name}">${f.label}${f.required ? ' <span class="required">*</span>' : ''}</label>
            <input type="${f.type}" 
                   id="category-${f.name}" 
                   name="${f.name}"
                   value="${f.value || ''}" 
                   placeholder="${f.placeholder || ''}"
                   ${f.maxLength ? `maxlength="${f.maxLength}"` : ''}
                   ${f.required ? 'required' : ''}>
        </div>
    `).join('');
    
    overlay.innerHTML = `
        <div class="modal category-modal">
            <div class="modal-header">
                <h2 class="modal-title">${title}</h2>
                <button class="modal-close" onclick="closeCategoryModal(this)">×</button>
            </div>
            <form class="modal-body" onsubmit="handleCategoryFormSubmit(event, this)">
                ${fieldsHtml}
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="closeCategoryModal(this)">キャンセル</button>
                    <button type="submit" class="btn btn-primary">保存</button>
                </div>
            </form>
        </div>
    `;
    
    // onSubmitコールバックを保存
    overlay._onSubmit = onSubmit;
    
    // オーバーレイクリックで閉じる
    overlay.onclick = (e) => {
        if (e.target === overlay) {
            overlay.remove();
        }
    };
    
    return overlay;
}

// カテゴリモーダルを閉じる
function closeCategoryModal(element) {
    const overlay = element.closest('.category-modal-overlay');
    if (overlay) overlay.remove();
}

// カテゴリフォーム送信処理
function handleCategoryFormSubmit(event, form) {
    event.preventDefault();
    const overlay = form.closest('.category-modal-overlay');
    const formData = new FormData(form);
    const data = {};
    formData.forEach((value, key) => {
        data[key] = value;
    });
    
    if (overlay._onSubmit) {
        overlay._onSubmit(data);
    }
    overlay.remove();
}

// PMA追加
function addPMA(data) {
    const newPMA = {
        id: 'pma-' + Date.now(),
        name: data.name,
        icon: data.icon || '📦',
        infoCategories: [],
        createdAt: new Date().toISOString()
    };
    
    state.productCategories.push(newPMA);
    saveToFirebase('productCategories', state.productCategories);
    renderAdminPanel();
}

// PMA更新
function updatePMA(pmaId, data) {
    const pma = state.productCategories.find(p => p.id === pmaId);
    if (!pma) return;
    
    pma.name = data.name;
    pma.icon = data.icon || '📦';
    pma.updatedAt = new Date().toISOString();
    
    saveToFirebase('productCategories', state.productCategories);
    renderAdminPanel();
}

// PMA削除確認
function confirmDeletePMA(pmaId) {
    const pma = state.productCategories.find(p => p.id === pmaId);
    if (!pma) return;
    
    if (confirm(`「${pma.name}」を削除しますか？\n含まれる情報分類・小分類もすべて削除されます。`)) {
        deletePMA(pmaId);
    }
}

// PMA削除
function deletePMA(pmaId) {
    state.productCategories = state.productCategories.filter(p => p.id !== pmaId);
    saveToFirebase('productCategories', state.productCategories);
    renderAdminPanel();
}

// 情報分類追加
function addInfoCategory(pmaId, data) {
    const pma = state.productCategories.find(p => p.id === pmaId);
    if (!pma) return;
    
    if (!pma.infoCategories) pma.infoCategories = [];
    
    pma.infoCategories.push({
        id: 'info-' + Date.now(),
        name: data.name,
        subCategories: [],
        createdAt: new Date().toISOString()
    });
    
    saveToFirebase('productCategories', state.productCategories);
    renderAdminPanel();
}

// 情報分類更新
function updateInfoCategory(pmaId, infoId, data) {
    const pma = state.productCategories.find(p => p.id === pmaId);
    const info = pma?.infoCategories?.find(i => i.id === infoId);
    if (!info) return;
    
    info.name = data.name;
    info.updatedAt = new Date().toISOString();
    
    saveToFirebase('productCategories', state.productCategories);
    renderAdminPanel();
}

// 情報分類削除確認
function confirmDeleteInfoCategory(pmaId, infoId) {
    const pma = state.productCategories.find(p => p.id === pmaId);
    const info = pma?.infoCategories?.find(i => i.id === infoId);
    if (!info) return;
    
    if (confirm(`「${info.name}」を削除しますか？\n含まれる小分類もすべて削除されます。`)) {
        deleteInfoCategory(pmaId, infoId);
    }
}

// 情報分類削除
function deleteInfoCategory(pmaId, infoId) {
    const pma = state.productCategories.find(p => p.id === pmaId);
    if (!pma) return;
    
    pma.infoCategories = pma.infoCategories.filter(i => i.id !== infoId);
    saveToFirebase('productCategories', state.productCategories);
    renderAdminPanel();
}

// フィードバック集計をレンダリング（管理者専用）
function renderFeedbackStats(container) {
    const feedbackData = state.orderAdvice?.feedbackData || {};
    const feedbackList = Object.values(feedbackData);
    
    console.log('renderFeedbackStats called', { feedbackData, feedbackList });
    
    // フィルター状態の初期化
    if (!state.feedbackFilter) {
        state.feedbackFilter = {
            period: 'all',
            staffName: 'all',
            startDate: '',
            endDate: ''
        };
    }
    
    // 担当者リストを作成
    const staffNames = [...new Set(feedbackList.map(f => f.submittedBy).filter(Boolean))].sort();
    
    // フィルターUI
    container.innerHTML = `
        <div class="feedback-stats-container">
            <div class="feedback-stats-header">
                <h3>📊 発注フィードバック集計</h3>
                <p style="color: var(--text-secondary); font-size: 0.85rem; margin-top: 4px;">
                    登録件数: ${feedbackList.length}件
                </p>
            </div>
            
            <div class="feedback-filters">
                <div class="filter-group">
                    <label>期間:</label>
                    <select id="feedbackPeriodFilter" onchange="updateFeedbackFilter('period', this.value)">
                        <option value="all" ${state.feedbackFilter.period === 'all' ? 'selected' : ''}>すべて</option>
                        <option value="week" ${state.feedbackFilter.period === 'week' ? 'selected' : ''}>直近1週間</option>
                        <option value="month" ${state.feedbackFilter.period === 'month' ? 'selected' : ''}>直近1ヶ月</option>
                        <option value="custom" ${state.feedbackFilter.period === 'custom' ? 'selected' : ''}>期間指定</option>
                    </select>
                </div>
                
                <div class="filter-group custom-date-range" id="customDateRange" style="display: ${state.feedbackFilter.period === 'custom' ? 'flex' : 'none'}">
                    <input type="date" id="feedbackStartDate" value="${state.feedbackFilter.startDate}" onchange="updateFeedbackFilter('startDate', this.value)">
                    <span>〜</span>
                    <input type="date" id="feedbackEndDate" value="${state.feedbackFilter.endDate}" onchange="updateFeedbackFilter('endDate', this.value)">
                </div>
                
                <div class="filter-group">
                    <label>担当者:</label>
                    <select id="feedbackStaffFilter" onchange="updateFeedbackFilter('staffName', this.value)">
                        <option value="all" ${state.feedbackFilter.staffName === 'all' ? 'selected' : ''}>全員</option>
                        ${staffNames.map(name => `<option value="${name}" ${state.feedbackFilter.staffName === name ? 'selected' : ''}>${name}</option>`).join('')}
                    </select>
                </div>
            </div>
            
            <div class="feedback-stats-summary" id="feedbackSummary"></div>
            
            <div class="feedback-stats-tabs">
                <button class="stats-tab active" data-view="byStaff" onclick="switchFeedbackView('byStaff')">👤 担当者別</button>
                <button class="stats-tab" data-view="byDate" onclick="switchFeedbackView('byDate')">📅 日付別</button>
                <button class="stats-tab" data-view="list" onclick="switchFeedbackView('list')">📋 一覧</button>
            </div>
            
            <div class="feedback-stats-content" id="feedbackStatsContent"></div>
        </div>
    `;
    
    // 初期表示
    if (!state.feedbackView) state.feedbackView = 'byStaff';
    renderFeedbackContent(feedbackList);
}

// フィードバックフィルター更新
function updateFeedbackFilter(key, value) {
    state.feedbackFilter[key] = value;
    
    // 期間指定の表示切り替え
    const customRange = document.getElementById('customDateRange');
    if (customRange) {
        customRange.style.display = state.feedbackFilter.period === 'custom' ? 'flex' : 'none';
    }
    
    renderFeedbackContent(Object.values(state.orderAdvice.feedbackData || {}));
}

// フィードバック表示切り替え
function switchFeedbackView(view) {
    state.feedbackView = view;
    
    // タブのアクティブ状態を更新
    document.querySelectorAll('.stats-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.view === view);
    });
    
    renderFeedbackContent(Object.values(state.orderAdvice.feedbackData || {}));
}

// フィードバック内容をレンダリング
function renderFeedbackContent(feedbackList) {
    // フィルタリング
    let filtered = [...feedbackList];
    
    // 期間フィルター
    if (state.feedbackFilter.period !== 'all') {
        const now = new Date();
        let startDate;
        
        if (state.feedbackFilter.period === 'week') {
            startDate = new Date(now);
            startDate.setDate(startDate.getDate() - 7);
        } else if (state.feedbackFilter.period === 'month') {
            startDate = new Date(now);
            startDate.setMonth(startDate.getMonth() - 1);
        } else if (state.feedbackFilter.period === 'custom') {
            if (state.feedbackFilter.startDate) {
                startDate = new Date(state.feedbackFilter.startDate);
            }
            if (state.feedbackFilter.endDate) {
                const endDate = new Date(state.feedbackFilter.endDate);
                endDate.setHours(23, 59, 59);
                filtered = filtered.filter(f => new Date(f.submittedAt) <= endDate);
            }
        }
        
        if (startDate) {
            filtered = filtered.filter(f => new Date(f.submittedAt) >= startDate);
        }
    }
    
    // 担当者フィルター
    if (state.feedbackFilter.staffName !== 'all') {
        filtered = filtered.filter(f => f.submittedBy === state.feedbackFilter.staffName);
    }
    
    // サマリー更新
    const summaryEl = document.getElementById('feedbackSummary');
    if (summaryEl) {
        const totalCount = filtered.length;
        const staffCount = new Set(filtered.map(f => f.submittedBy)).size;
        const ratingCounts = {
            excellent: filtered.filter(f => f.rating === 'excellent').length,
            good: filtered.filter(f => f.rating === 'good').length,
            fair: filtered.filter(f => f.rating === 'fair').length,
            poor: filtered.filter(f => f.rating === 'poor').length
        };
        
        summaryEl.innerHTML = `
            <div class="summary-cards">
                <div class="summary-card">
                    <div class="summary-value">${totalCount}</div>
                    <div class="summary-label">総フィードバック数</div>
                </div>
                <div class="summary-card">
                    <div class="summary-value">${staffCount}</div>
                    <div class="summary-label">担当者数</div>
                </div>
                <div class="summary-card rating-card">
                    <div class="rating-breakdown">
                        <span class="rating-item excellent">◎ ${ratingCounts.excellent}</span>
                        <span class="rating-item good">○ ${ratingCounts.good}</span>
                        <span class="rating-item fair">△ ${ratingCounts.fair}</span>
                        <span class="rating-item poor">× ${ratingCounts.poor}</span>
                    </div>
                    <div class="summary-label">評価内訳</div>
                </div>
            </div>
        `;
    }
    
    // コンテンツ更新
    const contentEl = document.getElementById('feedbackStatsContent');
    if (!contentEl) return;
    
    if (filtered.length === 0) {
        contentEl.innerHTML = '<p class="no-data-message">フィードバックデータがありません</p>';
        return;
    }
    
    if (state.feedbackView === 'byStaff') {
        renderFeedbackByStaff(contentEl, filtered);
    } else if (state.feedbackView === 'byDate') {
        renderFeedbackByDate(contentEl, filtered);
    } else {
        renderFeedbackList(contentEl, filtered);
    }
}

// 担当者別表示
function renderFeedbackByStaff(container, feedbackList) {
    // 担当者ごとにグループ化
    const byStaff = {};
    feedbackList.forEach(f => {
        const name = f.submittedBy || '不明';
        if (!byStaff[name]) {
            byStaff[name] = [];
        }
        byStaff[name].push(f);
    });
    
    // フィードバック数で降順ソート
    const sortedStaff = Object.entries(byStaff).sort((a, b) => b[1].length - a[1].length);
    
    let html = '<div class="staff-stats-list">';
    
    sortedStaff.forEach(([staffName, feedbacks]) => {
        const ratingCounts = {
            excellent: feedbacks.filter(f => f.rating === 'excellent').length,
            good: feedbacks.filter(f => f.rating === 'good').length,
            fair: feedbacks.filter(f => f.rating === 'fair').length,
            poor: feedbacks.filter(f => f.rating === 'poor').length
        };
        
        // 最新のフィードバック日時
        const latestFeedback = feedbacks.sort((a, b) => 
            new Date(b.submittedAt) - new Date(a.submittedAt)
        )[0];
        const latestDate = latestFeedback ? formatDateTime(latestFeedback.submittedAt) : '-';
        
        html += `
            <div class="staff-stat-card">
                <div class="staff-stat-header">
                    <div class="staff-avatar">${staffName.charAt(0)}</div>
                    <div class="staff-info">
                        <div class="staff-name">${staffName}</div>
                        <div class="staff-meta">最終フィードバック: ${latestDate}</div>
                    </div>
                    <div class="staff-count">${feedbacks.length}件</div>
                </div>
                <div class="staff-rating-bars">
                    <div class="rating-bar-row">
                        <span class="rating-label">◎ 的中</span>
                        <div class="rating-bar">
                            <div class="rating-bar-fill excellent" style="width: ${feedbacks.length > 0 ? (ratingCounts.excellent / feedbacks.length * 100) : 0}%"></div>
                        </div>
                        <span class="rating-count">${ratingCounts.excellent}</span>
                    </div>
                    <div class="rating-bar-row">
                        <span class="rating-label">○ まあまあ</span>
                        <div class="rating-bar">
                            <div class="rating-bar-fill good" style="width: ${feedbacks.length > 0 ? (ratingCounts.good / feedbacks.length * 100) : 0}%"></div>
                        </div>
                        <span class="rating-count">${ratingCounts.good}</span>
                    </div>
                    <div class="rating-bar-row">
                        <span class="rating-label">△ 普通</span>
                        <div class="rating-bar">
                            <div class="rating-bar-fill fair" style="width: ${feedbacks.length > 0 ? (ratingCounts.fair / feedbacks.length * 100) : 0}%"></div>
                        </div>
                        <span class="rating-count">${ratingCounts.fair}</span>
                    </div>
                    <div class="rating-bar-row">
                        <span class="rating-label">× 外れ</span>
                        <div class="rating-bar">
                            <div class="rating-bar-fill poor" style="width: ${feedbacks.length > 0 ? (ratingCounts.poor / feedbacks.length * 100) : 0}%"></div>
                        </div>
                        <span class="rating-count">${ratingCounts.poor}</span>
                    </div>
                </div>
            </div>
        `;
    });
    
    html += '</div>';
    container.innerHTML = html;
}

// 日付別表示
function renderFeedbackByDate(container, feedbackList) {
    // 日付ごとにグループ化（フィードバック送信日）
    const byDate = {};
    feedbackList.forEach(f => {
        const dateStr = f.submittedAt ? f.submittedAt.split('T')[0] : 'unknown';
        if (!byDate[dateStr]) {
            byDate[dateStr] = [];
        }
        byDate[dateStr].push(f);
    });
    
    // 日付で降順ソート
    const sortedDates = Object.entries(byDate).sort((a, b) => b[0].localeCompare(a[0]));
    
    let html = '<div class="date-stats-list">';
    
    sortedDates.forEach(([dateStr, feedbacks]) => {
        const date = new Date(dateStr);
        const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
        const displayDate = `${date.getMonth() + 1}/${date.getDate()}（${dayNames[date.getDay()]}）`;
        
        // 担当者ごとに集計
        const staffCounts = {};
        feedbacks.forEach(f => {
            const name = f.submittedBy || '不明';
            staffCounts[name] = (staffCounts[name] || 0) + 1;
        });
        
        html += `
            <div class="date-stat-card">
                <div class="date-stat-header">
                    <span class="date-display">${displayDate}</span>
                    <span class="date-count">${feedbacks.length}件のフィードバック</span>
                </div>
                <div class="date-staff-list">
                    ${Object.entries(staffCounts).map(([name, count]) => `
                        <span class="staff-chip">${name}: ${count}件</span>
                    `).join('')}
                </div>
            </div>
        `;
    });
    
    html += '</div>';
    container.innerHTML = html;
}

// 一覧表示
function renderFeedbackList(container, feedbackList) {
    // 送信日時で降順ソート
    const sorted = [...feedbackList].sort((a, b) => 
        new Date(b.submittedAt) - new Date(a.submittedAt)
    );
    
    // カテゴリマップを作成
    const categoryMap = {};
    ORDER_ADVICE_CATEGORIES.forEach(cat => {
        categoryMap[cat.id] = cat;
    });
    
    const ratingLabels = {
        excellent: '◎ 的中',
        good: '○ まあまあ',
        fair: '△ 普通',
        poor: '× 外れ'
    };
    
    let html = '<div class="feedback-list-table"><table><thead><tr><th>送信日時</th><th>担当者</th><th>対象日</th><th>カテゴリ</th><th>評価</th><th>詳細</th></tr></thead><tbody>';
    
    sorted.forEach(f => {
        const category = categoryMap[f.categoryId];
        const categoryName = category ? `${category.icon} ${category.name}` : f.categoryId;
        const ratingLabel = ratingLabels[f.rating] || '-';
        const ratingClass = f.rating || '';
        
        const details = [];
        if (f.oversold) details.push(`売れ残り: ${f.oversold}`);
        if (f.undersold) details.push(`欠品: ${f.undersold}`);
        if (f.notes) details.push(`メモ: ${f.notes}`);
        
        html += `
            <tr>
                <td>${formatDateTime(f.submittedAt)}</td>
                <td>${f.submittedBy || '不明'}</td>
                <td>${f.date || '-'}</td>
                <td class="category-cell">${categoryName}</td>
                <td class="rating-cell ${ratingClass}">${ratingLabel}</td>
                <td class="details-cell">${details.length > 0 ? details.join('<br>') : '-'}</td>
            </tr>
        `;
    });
    
    html += '</tbody></table></div>';
    container.innerHTML = html;
}

// フィードバックデータをFirebaseから読み込み
function loadOrderFeedback() {
    // 再ログイン時の二重登録を防いでから張り直す
    database.ref('orderFeedback').off('value');
    database.ref('orderFeedback').on('value', snap => {
        const data = snap.val();
        if (data) {
            state.orderAdvice.feedbackData = data;
        }
    });
}

// ========================================
// 利用統計機能
// ========================================

// 利用統計の表示関数
function renderUsageStats(container) {
    const stats = state.usageStats || [];
    
    // 期間フィルター用の日付を計算
    const today = new Date();
    const todayStr = formatDate(today);
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const weekAgoStr = formatDate(weekAgo);
    const monthAgo = new Date(today);
    monthAgo.setDate(monthAgo.getDate() - 30);
    const monthAgoStr = formatDate(monthAgo);
    
    // 現在のフィルター設定を取得
    const currentPeriod = state.usageStatsPeriod || 'week';
    const currentView = state.usageStatsView || 'byFeature';
    
    // 期間でフィルター
    let filtered = stats;
    if (currentPeriod === 'today') {
        filtered = stats.filter(s => s.date === todayStr);
    } else if (currentPeriod === 'week') {
        filtered = stats.filter(s => s.date >= weekAgoStr);
    } else if (currentPeriod === 'month') {
        filtered = stats.filter(s => s.date >= monthAgoStr);
    }
    
    // サマリー統計を計算
    const totalActions = filtered.length;
    const uniqueUsers = [...new Set(filtered.map(s => s.userId || s.userName))].length;
    const uniqueFeatures = [...new Set(filtered.map(s => s.featureId))].length;
    
    // 機能別集計
    const byFeature = {};
    filtered.forEach(s => {
        if (!byFeature[s.featureId]) {
            byFeature[s.featureId] = {
                featureId: s.featureId,
                featureName: s.featureName,
                category: s.category,
                count: 0,
                users: new Set()
            };
        }
        byFeature[s.featureId].count++;
        byFeature[s.featureId].users.add(s.userName);
    });
    
    // ユーザー別集計（機能ごとの詳細も含む）
    // userId（Firebase Auth UID）をキーとし、旧データはuserNameをキーにフォールバック
    const byUser = {};
    filtered.forEach(s => {
        const userKey = s.userId || s.userName;
        if (!byUser[userKey]) {
            byUser[userKey] = {
                userName: s.userName,
                userId: s.userId || null,
                userEmail: s.userEmail || null,
                count: 0,
                features: new Set(),
                featureDetails: {}, // 機能ごとの詳細
                categoryDetails: {}, // カテゴリごとの詳細
                recentActions: [] // 最近のアクション
            };
        }
        // より新しいデータで表示名・メールを更新
        if (s.userId && s.userEmail) {
            byUser[userKey].userEmail = s.userEmail;
            byUser[userKey].userName = s.userName;
        }
        byUser[userKey].count++;
        byUser[userKey].features.add(s.featureId);

        // 機能ごとの使用回数を記録
        if (!byUser[userKey].featureDetails[s.featureId]) {
            byUser[userKey].featureDetails[s.featureId] = {
                featureId: s.featureId,
                featureName: s.featureName,
                category: s.category,
                count: 0,
                lastUsed: null
            };
        }
        byUser[userKey].featureDetails[s.featureId].count++;
        byUser[userKey].featureDetails[s.featureId].lastUsed = s.timestamp;

        // カテゴリごとの使用回数を記録
        if (!byUser[userKey].categoryDetails[s.category]) {
            byUser[userKey].categoryDetails[s.category] = {
                category: s.category,
                count: 0,
                features: new Set()
            };
        }
        byUser[userKey].categoryDetails[s.category].count++;
        byUser[userKey].categoryDetails[s.category].features.add(s.featureId);

        // 最近のアクション（最新20件まで）
        if (byUser[userKey].recentActions.length < 20) {
            byUser[userKey].recentActions.push({
                featureId: s.featureId,
                featureName: s.featureName,
                category: s.category,
                targetName: s.targetName || null,
                timestamp: s.timestamp
            });
        }
    });
    
    // 各ユーザーの最近のアクションを時系列でソート（新しい順）
    Object.values(byUser).forEach(u => {
        u.recentActions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    });
    
    // カテゴリ別集計
    const byCategory = {};
    filtered.forEach(s => {
        if (!byCategory[s.category]) {
            byCategory[s.category] = { count: 0, features: new Set() };
        }
        byCategory[s.category].count++;
        byCategory[s.category].features.add(s.featureId);
    });
    
    // 未使用機能を特定
    const usedFeatures = new Set(filtered.map(s => s.featureId));
    const unusedFeatures = Object.keys(USAGE_FEATURES).filter(f => !usedFeatures.has(f));
    
    container.innerHTML = `
        <div class="usage-stats-container">
            <div class="usage-stats-header">
                <h3>📊 利用統計</h3>
                <div class="usage-stats-controls">
                    <div class="filter-group">
                        <label>期間:</label>
                        <select id="usagePeriodFilter" onchange="changeUsageStatsPeriod(this.value)">
                            <option value="today" ${currentPeriod === 'today' ? 'selected' : ''}>今日</option>
                            <option value="week" ${currentPeriod === 'week' ? 'selected' : ''}>過去7日間</option>
                            <option value="month" ${currentPeriod === 'month' ? 'selected' : ''}>過去30日間</option>
                            <option value="all" ${currentPeriod === 'all' ? 'selected' : ''}>全期間</option>
                        </select>
                    </div>
                    <div class="filter-group">
                        <label>表示:</label>
                        <select id="usageViewFilter" onchange="changeUsageStatsView(this.value)">
                            <option value="byFeature" ${currentView === 'byFeature' ? 'selected' : ''}>機能別</option>
                            <option value="byUser" ${currentView === 'byUser' ? 'selected' : ''}>ユーザー別</option>
                            <option value="byCategory" ${currentView === 'byCategory' ? 'selected' : ''}>カテゴリ別</option>
                            <option value="unused" ${currentView === 'unused' ? 'selected' : ''}>未使用機能</option>
                            <option value="timeline" ${currentView === 'timeline' ? 'selected' : ''}>タイムライン</option>
                        </select>
                    </div>
                    <button class="btn btn-danger btn-sm" onclick="clearUsageStats()">🗑️ データクリア</button>
                </div>
            </div>
            
            <div class="usage-stats-summary">
                <div class="summary-card">
                    <div class="summary-value">${totalActions}</div>
                    <div class="summary-label">総アクション数</div>
                </div>
                <div class="summary-card">
                    <div class="summary-value">${uniqueUsers}</div>
                    <div class="summary-label">アクティブユーザー</div>
                </div>
                <div class="summary-card">
                    <div class="summary-value">${uniqueFeatures}</div>
                    <div class="summary-label">使用機能数</div>
                </div>
                <div class="summary-card">
                    <div class="summary-value">${unusedFeatures.length}</div>
                    <div class="summary-label">未使用機能</div>
                </div>
            </div>
            
            <div class="usage-stats-content" id="usageStatsContent"></div>
        </div>
    `;
    
    const contentEl = document.getElementById('usageStatsContent');
    
    if (currentView === 'byFeature') {
        renderUsageByFeature(contentEl, byFeature);
    } else if (currentView === 'byUser') {
        renderUsageByUser(contentEl, byUser);
    } else if (currentView === 'byCategory') {
        renderUsageByCategory(contentEl, byCategory);
    } else if (currentView === 'unused') {
        renderUnusedFeatures(contentEl, unusedFeatures);
    } else if (currentView === 'timeline') {
        renderUsageTimeline(contentEl, filtered);
    }
}

// 機能別表示
function renderUsageByFeature(container, byFeature) {
    const sorted = Object.values(byFeature).sort((a, b) => b.count - a.count);
    
    if (sorted.length === 0) {
        container.innerHTML = '<p class="no-data-message">この期間の利用データはありません</p>';
        return;
    }
    
    const maxCount = sorted[0]?.count || 1;
    
    let html = '<div class="usage-feature-list">';
    sorted.forEach(f => {
        const feature = USAGE_FEATURES[f.featureId];
        const icon = feature?.icon || '📌';
        const percentage = (f.count / maxCount * 100).toFixed(0);
        
        html += `
            <div class="usage-feature-item">
                <div class="feature-info">
                    <span class="feature-icon">${icon}</span>
                    <div class="feature-details">
                        <span class="feature-name">${f.featureName}</span>
                        <span class="feature-category">${f.category}</span>
                    </div>
                </div>
                <div class="feature-stats">
                    <div class="usage-bar-container">
                        <div class="usage-bar" style="width: ${percentage}%"></div>
                    </div>
                    <span class="usage-count">${f.count}回</span>
                    <span class="usage-users">${f.users.size}人</span>
                </div>
            </div>
        `;
    });
    html += '</div>';
    container.innerHTML = html;
}

// ユーザー別表示
function renderUsageByUser(container, byUser) {
    const sorted = Object.values(byUser).sort((a, b) => b.count - a.count);
    
    if (sorted.length === 0) {
        container.innerHTML = '<p class="no-data-message">この期間の利用データはありません</p>';
        return;
    }
    
    const maxCount = sorted[0]?.count || 1;
    
    let html = '<div class="usage-user-list">';
    sorted.forEach((u, index) => {
        const percentage = (u.count / maxCount * 100).toFixed(0);
        const userId = `user-detail-${index}`;
        
        // カテゴリ別の使用状況をソート
        const sortedCategories = Object.values(u.categoryDetails || {}).sort((a, b) => b.count - a.count);
        
        // 機能別の使用状況をソート
        const sortedFeatures = Object.values(u.featureDetails || {}).sort((a, b) => b.count - a.count);
        
        const emailDisplay = u.userEmail ? `<span class="user-email">${u.userEmail}</span>` : '<span class="user-email legacy">旧データ（未ログイン時）</span>';

        html += `
            <div class="usage-user-card">
                <div class="usage-user-item" onclick="toggleUserDetail('${userId}')">
                    <div class="user-info">
                        <div class="user-avatar">${u.userName.charAt(0)}</div>
                        <div class="user-name-section">
                            <span class="user-name">${u.userName}</span>
                            ${emailDisplay}
                            <span class="user-summary">${sortedCategories.slice(0, 2).map(c => c.category).join('・') || '-'}</span>
                        </div>
                    </div>
                    <div class="user-stats">
                        <div class="usage-bar-container">
                            <div class="usage-bar" style="width: ${percentage}%"></div>
                        </div>
                        <span class="usage-count">${u.count}回</span>
                        <span class="usage-features">${u.features.size}機能</span>
                        <span class="user-expand-icon" id="${userId}-icon">▼</span>
                    </div>
                </div>
                
                <div class="user-detail-panel" id="${userId}" style="display: none;">
                    <div class="user-detail-tabs">
                        <button class="user-detail-tab active" onclick="switchUserDetailTab('${userId}', 'category', event)">カテゴリ別</button>
                        <button class="user-detail-tab" onclick="switchUserDetailTab('${userId}', 'feature', event)">機能別</button>
                        <button class="user-detail-tab" onclick="switchUserDetailTab('${userId}', 'recent', event)">最近の操作</button>
                    </div>
                    
                    <div class="user-detail-content" id="${userId}-category">
                        ${renderUserCategoryDetail(sortedCategories)}
                    </div>
                    
                    <div class="user-detail-content" id="${userId}-feature" style="display: none;">
                        ${renderUserFeatureDetail(sortedFeatures)}
                    </div>
                    
                    <div class="user-detail-content" id="${userId}-recent" style="display: none;">
                        ${renderUserRecentActions(u.recentActions || [])}
                    </div>
                </div>
            </div>
        `;
    });
    html += '</div>';
    container.innerHTML = html;
}

// ユーザー詳細の展開/折りたたみ
function toggleUserDetail(userId) {
    const panel = document.getElementById(userId);
    const icon = document.getElementById(`${userId}-icon`);
    if (panel) {
        if (panel.style.display === 'none') {
            panel.style.display = 'block';
            if (icon) icon.textContent = '▲';
        } else {
            panel.style.display = 'none';
            if (icon) icon.textContent = '▼';
        }
    }
}

// ユーザー詳細タブの切り替え
function switchUserDetailTab(userId, tab, event) {
    // タブボタンのアクティブ状態を切り替え
    const tabContainer = event.target.parentElement;
    tabContainer.querySelectorAll('.user-detail-tab').forEach(t => t.classList.remove('active'));
    event.target.classList.add('active');
    
    // コンテンツの表示/非表示を切り替え
    ['category', 'feature', 'recent'].forEach(t => {
        const content = document.getElementById(`${userId}-${t}`);
        if (content) {
            content.style.display = t === tab ? 'block' : 'none';
        }
    });
}

// カテゴリ別詳細をレンダリング
function renderUserCategoryDetail(categories) {
    if (!categories || categories.length === 0) {
        return '<p class="no-data-message">データがありません</p>';
    }
    
    const maxCount = categories[0]?.count || 1;
    
    let html = '<div class="user-category-detail-list">';
    categories.forEach(c => {
        const percentage = (c.count / maxCount * 100).toFixed(0);
        html += `
            <div class="user-category-detail-item">
                <div class="category-detail-name">${c.category}</div>
                <div class="category-detail-stats">
                    <div class="mini-bar-container">
                        <div class="mini-bar" style="width: ${percentage}%"></div>
                    </div>
                    <span class="category-detail-count">${c.count}回</span>
                    <span class="category-detail-features">${c.features.size}機能</span>
                </div>
            </div>
        `;
    });
    html += '</div>';
    return html;
}

// 機能別詳細をレンダリング
function renderUserFeatureDetail(features) {
    if (!features || features.length === 0) {
        return '<p class="no-data-message">データがありません</p>';
    }
    
    const maxCount = features[0]?.count || 1;
    
    let html = '<div class="user-feature-detail-list">';
    features.forEach(f => {
        const feature = USAGE_FEATURES[f.featureId];
        const icon = feature?.icon || '📌';
        const percentage = (f.count / maxCount * 100).toFixed(0);
        const lastUsed = f.lastUsed ? formatLastUsed(f.lastUsed) : '-';
        
        html += `
            <div class="user-feature-detail-item">
                <div class="feature-detail-info">
                    <span class="feature-detail-icon">${icon}</span>
                    <div class="feature-detail-text">
                        <span class="feature-detail-name">${f.featureName}</span>
                        <span class="feature-detail-category">${f.category}</span>
                    </div>
                </div>
                <div class="feature-detail-stats">
                    <div class="mini-bar-container">
                        <div class="mini-bar feature-bar" style="width: ${percentage}%"></div>
                    </div>
                    <span class="feature-detail-count">${f.count}回</span>
                    <span class="feature-detail-last">最終: ${lastUsed}</span>
                </div>
            </div>
        `;
    });
    html += '</div>';
    return html;
}

// 最近のアクションをレンダリング
function renderUserRecentActions(actions) {
    if (!actions || actions.length === 0) {
        return '<p class="no-data-message">データがありません</p>';
    }
    
    let html = '<div class="user-recent-actions">';
    actions.forEach(a => {
        const feature = USAGE_FEATURES[a.featureId];
        const icon = feature?.icon || '📌';
        const time = new Date(a.timestamp);
        const timeStr = `${time.getMonth() + 1}/${time.getDate()} ${time.getHours()}:${String(time.getMinutes()).padStart(2, '0')}`;
        
        const targetLabel = a.targetName ? `<span class="recent-action-target">→ ${a.targetName}</span>` : '';

        html += `
            <div class="user-recent-action-item">
                <span class="recent-action-time">${timeStr}</span>
                <span class="recent-action-icon">${icon}</span>
                <span class="recent-action-name">${a.featureName}</span>
                ${targetLabel}
                <span class="recent-action-category">${a.category}</span>
            </div>
        `;
    });
    html += '</div>';
    return html;
}

// 最終使用日時をフォーマット
function formatLastUsed(timestamp) {
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;
    
    // 1時間以内
    if (diff < 3600000) {
        const mins = Math.floor(diff / 60000);
        return `${mins}分前`;
    }
    // 24時間以内
    if (diff < 86400000) {
        const hours = Math.floor(diff / 3600000);
        return `${hours}時間前`;
    }
    // それ以外
    return `${date.getMonth() + 1}/${date.getDate()}`;
}

// カテゴリ別表示
function renderUsageByCategory(container, byCategory) {
    const sorted = Object.entries(byCategory).sort((a, b) => b[1].count - a[1].count);
    
    if (sorted.length === 0) {
        container.innerHTML = '<p class="no-data-message">この期間の利用データはありません</p>';
        return;
    }
    
    const maxCount = sorted[0]?.[1].count || 1;
    
    let html = '<div class="usage-category-list">';
    sorted.forEach(([category, data]) => {
        const percentage = (data.count / maxCount * 100).toFixed(0);
        
        html += `
            <div class="usage-category-item">
                <div class="category-info">
                    <span class="category-name">${category}</span>
                </div>
                <div class="category-stats">
                    <div class="usage-bar-container">
                        <div class="usage-bar category-bar" style="width: ${percentage}%"></div>
                    </div>
                    <span class="usage-count">${data.count}回</span>
                    <span class="usage-features">${data.features.size}機能</span>
                </div>
            </div>
        `;
    });
    html += '</div>';
    container.innerHTML = html;
}

// 未使用機能表示
function renderUnusedFeatures(container, unusedFeatures) {
    if (unusedFeatures.length === 0) {
        container.innerHTML = '<p class="success-message">🎉 すべての機能が使用されています！</p>';
        return;
    }
    
    // カテゴリごとにグループ化
    const byCategory = {};
    unusedFeatures.forEach(fId => {
        const feature = USAGE_FEATURES[fId];
        if (!feature) return;
        if (!byCategory[feature.category]) {
            byCategory[feature.category] = [];
        }
        byCategory[feature.category].push({ id: fId, ...feature });
    });
    
    let html = '<div class="unused-features-list">';
    html += '<p class="unused-description">以下の機能は選択期間中に使用されていません。削除または改善を検討してください。</p>';
    
    Object.entries(byCategory).forEach(([category, features]) => {
        html += `
            <div class="unused-category">
                <h4 class="unused-category-title">${category}</h4>
                <div class="unused-features-grid">
                    ${features.map(f => `
                        <div class="unused-feature-card">
                            <span class="feature-icon">${f.icon}</span>
                            <span class="feature-name">${f.name}</span>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    });
    html += '</div>';
    container.innerHTML = html;
}

// タイムライン表示
function renderUsageTimeline(container, filtered) {
    const sorted = [...filtered].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    
    if (sorted.length === 0) {
        container.innerHTML = '<p class="no-data-message">この期間の利用データはありません</p>';
        return;
    }
    
    // 最新100件のみ表示
    const limited = sorted.slice(0, 100);
    
    let html = '<div class="usage-timeline">';
    html += `<p class="timeline-info">最新${Math.min(sorted.length, 100)}件を表示 ${sorted.length > 100 ? `(全${sorted.length}件)` : ''}</p>`;
    
    let currentDate = '';
    limited.forEach(s => {
        const date = s.date;
        if (date !== currentDate) {
            if (currentDate) html += '</div>';
            const d = new Date(date);
            const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
            html += `<div class="timeline-date-header">${d.getMonth() + 1}/${d.getDate()}（${dayNames[d.getDay()]}）</div>`;
            html += '<div class="timeline-entries">';
            currentDate = date;
        }
        
        const feature = USAGE_FEATURES[s.featureId];
        const icon = feature?.icon || '📌';
        const time = new Date(s.timestamp);
        const timeStr = `${time.getHours()}:${String(time.getMinutes()).padStart(2, '0')}`;
        
        const targetInfo = s.targetName ? `<span class="timeline-target">→ ${s.targetName}</span>` : '';

        html += `
            <div class="timeline-entry">
                <span class="timeline-time">${timeStr}</span>
                <span class="timeline-icon">${icon}</span>
                <span class="timeline-feature">${s.featureName}</span>
                ${targetInfo}
                <span class="timeline-user">${s.userName}${s.userEmail ? ' (' + s.userEmail + ')' : ''}</span>
            </div>
        `;
    });
    if (currentDate) html += '</div>';
    html += '</div>';
    container.innerHTML = html;
}

// 期間フィルター変更
function changeUsageStatsPeriod(period) {
    state.usageStatsPeriod = period;
    renderAdminPanel();
}

// 表示切り替え
function changeUsageStatsView(view) {
    state.usageStatsView = view;
    renderAdminPanel();
}

// 利用統計データクリア
function clearUsageStats() {
    if (!confirm('利用統計データをすべて削除しますか？この操作は取り消せません。')) return;
    database.ref('usageStats').remove();
    state.usageStats = [];
    renderAdminPanel();
    showToast('利用統計データを削除しました');
}

// 発注アドバイスボタンのイベントリスナー
document.getElementById('orderAdviceBtn').addEventListener('click', showOrderAdviceScreen);

// モバイル用フローティングボタンのイベントリスナー
const orderAdviceBtnMobile = document.getElementById('orderAdviceBtnMobile');
if (orderAdviceBtnMobile) {
    orderAdviceBtnMobile.addEventListener('click', showOrderAdviceScreen);
}

// フィードバックデータの購読は認証確定後（onAuthStateChanged の承認済み分岐）に行う


// ==========================================
// プッシュ通知（店長用）
// アプリを閉じていても有給・休日申請をiPhoneに通知するための仕組み。
// 通知を受け取れるのは AUTO_ADMIN_STAFF_IDS のユーザーのみ。
// ==========================================

// FirebaseコンソールのWeb Push証明書（公開鍵）。未設定の間は有効化ボタンがエラー案内を出す
const PUSH_VAPID_KEY = '';

let swRegistration = null;

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js')
        .then(reg => { swRegistration = reg; })
        .catch(err => console.error('Service Worker 登録失敗:', err));
}

function getCurrentStaffId() {
    return (currentUser && currentUser.email) ? currentUser.email.split('@')[0] : null;
}

// FCMトークンは RTDB のキーにするため、キー禁止文字を無害化する
function sanitizeTokenKey(token) {
    return token.replace(/[.#$\[\]\/]/g, '_');
}

// PWAとして起動しているか（iOSではこれが真でないと通知APIが存在しない）
function isStandaloneMode() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
        || window.navigator.standalone === true;
}

function isPushEligible() {
    return AUTO_ADMIN_STAFF_IDS.includes(getCurrentStaffId() || '')
        && 'serviceWorker' in navigator
        && 'Notification' in window;
}

// 必ずボタンのonclick（ユーザー操作）から呼ぶこと。iOSは操作起点でないと許可ダイアログが出ない
async function enablePushNotifications() {
    try {
        if (!PUSH_VAPID_KEY) {
            alert('プッシュ通知の設定（VAPIDキー）がまだ登録されていません。管理者に連絡してください。');
            return;
        }
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            alert('通知が許可されませんでした。iPhoneの「設定 > 通知 > シフト管理」から許可してください。');
            return;
        }
        await registerFcmToken();
        showToast('プッシュ通知を有効化しました。申請が届くと通知されます。');
        renderAdminPanel();
    } catch (err) {
        console.error('プッシュ通知の有効化に失敗:', err);
        alert('プッシュ通知の有効化に失敗しました: ' + err.message);
    }
}

async function registerFcmToken() {
    const reg = swRegistration || await navigator.serviceWorker.ready;
    // messaging SDK は通知を実際に使う時だけ読み込む（バージョンは index.html の他の Firebase SDK と揃える）
    if (typeof firebase.messaging !== 'function') {
        await loadScriptOnce('https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js');
    }
    const messaging = firebase.messaging();
    const token = await messaging.getToken({
        vapidKey: PUSH_VAPID_KEY,
        serviceWorkerRegistration: reg
    });
    if (!token) throw new Error('通知トークンを取得できませんでした');
    const staffId = getCurrentStaffId();
    await database.ref('fcmTokens/' + staffId + '/' + sanitizeTokenKey(token)).set({
        token: token,
        updatedAt: new Date().toISOString(),
        ua: navigator.userAgent.slice(0, 120)
    });
}

// ログイン時に呼ばれる。許可済みならトークンをサイレント再取得して保存し直す
// （トークンローテーションへの追従。未許可なら何もしない）
function refreshFcmTokenIfGranted() {
    if (isPushEligible() && Notification.permission === 'granted' && PUSH_VAPID_KEY) {
        registerFcmToken().catch(err => console.error('FCMトークン再取得失敗:', err));
    }
}

// 管理者「設定」タブに出すプッシュ通知の状態表示・有効化ボタン
function getPushSettingsHtml() {
    // 店長（AUTO_ADMIN_STAFF_IDS）でログインしている時だけ表示する
    if (!AUTO_ADMIN_STAFF_IDS.includes(getCurrentStaffId() || '')) return '';

    let inner;
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        // iOSのSafariタブ内では通知APIが存在しない。PWAとして起動する案内を出す
        inner = isStandaloneMode()
            ? `<p style="color:var(--text-secondary);font-size:0.85em">この端末はプッシュ通知に対応していません</p>`
            : `<p style="color:var(--text-secondary);font-size:0.85em">Safariの共有メニューから「ホーム画面に追加」し、<br>そのアイコンから開くとプッシュ通知を設定できます</p>`;
    } else if (Notification.permission === 'granted') {
        inner = `<p style="color:var(--text-secondary);font-size:0.9em">✅ プッシュ通知: 有効</p>`;
    } else if (Notification.permission === 'denied') {
        inner = `<p style="color:var(--text-secondary);font-size:0.85em">通知がブロックされています。<br>iPhoneの「設定 &gt; 通知 &gt; シフト管理」から許可してください</p>`;
    } else {
        inner = `<button class="btn btn-primary" onclick="enablePushNotifications()">🔔 プッシュ通知を有効化</button>`;
    }
    return `<div style="margin-top:24px;padding-top:20px;border-top:1px solid var(--border-color, #eee)"><p style="margin-bottom:12px;color:var(--text-secondary)">申請のプッシュ通知（店長のみ）</p>${inner}</div>`;
}

// ========================================
// 販売記録アルバム（写真＋メモ）
// ストコン等の販売データ画面や売場の写真を残し、翌年の同じ時期に見返すための機能。
// - 見られるのは店長（AUTO_ADMIN_STAFF_IDS）と、店長が名簿に載せた人だけ。画面で隠すだけでなく
//   firebase_rules.json の salesPhoto* でも守っている
// - 1件の記録に写真を複数枚入れられる（売場の写真と販売データの写真を対にして残すため）。
//   種類（販売データ画面／売場・陳列）は写真ごとに持つ
// - 一覧用の salesPhotoIndex（小さなサムネイル付き）と、本体画像の salesPhotoData を分けて持つ。
//   一覧は軽く読み、本体は開いた1枚だけ読む
// - 保存は1件ずつの個別書き込み。saveToFirebase（全件上書き）は使わない
// - 翌年以降に見返すのが目的なので、古い記録の自動削除はしない
// ========================================
const SALES_PHOTO_KINDS = {
    // 並び順がそのまま画面の並び順になる（売場 → その結果の数字、の順で見せる）
    floor: { name: '売場・陳列', icon: '🛒' },
    screen: { name: '販売データ画面', icon: '🖥️' }
};
const SALES_PHOTO_MAX_EDGE = 1600;   // 本体の長辺。画面を撮った写真の文字が拡大して読める大きさ
const SALES_PHOTO_THUMB_EDGE = 240;  // 一覧用サムネイルの長辺
const SALES_PHOTO_ID_PATTERN = /^sp-[A-Za-z0-9]+$/;
const SALES_PHOTO_PID_PATTERN = /^[A-Za-z0-9]+$/;
const SALES_PHOTO_MAX_PER_RECORD = 10; // 1件の記録に入れられる写真の枚数

let salesPhotoAccess = false;
let salesPhotoIndex = [];
let salesPhotoIndexLoaded = false;
let salesPhotoFilter = { kind: 'all', tag: '' };

function spEscape(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// 'YYYY-MM-DD' を端末のタイムゾーンの日付として解釈する（new Date(文字列) は UTC 扱いでずれるため）
function spParseDate(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function spDateLabel(str) {
    const d = spParseDate(str);
    if (!d) return '';
    const holiday = getJapaneseHoliday(d);
    return `${d.getMonth() + 1}/${d.getDate()}(${'日月火水木金土'[d.getDay()]}${holiday ? '・祝' : ''})`;
}

// 保存されている画像は自前で作った JPEG の dataURL だけを表示対象にする
function spSafeImage(src) {
    return (typeof src === 'string' && src.startsWith('data:image/jpeg;base64,')) ? src : '';
}

function spParseTags(text) {
    const tags = String(text || '').split(/[,、\s　]+/).map(t => t.trim().slice(0, 20)).filter(Boolean);
    return [...new Set(tags)].slice(0, 10);
}

function isSalesPhotoManager() {
    return AUTO_ADMIN_STAFF_IDS.includes(getCurrentStaffId() || '');
}

function applySalesPhotoAccess(ok) {
    salesPhotoAccess = ok;
    const section = document.getElementById('salesPhotoSection');
    if (section) section.style.display = ok ? '' : 'none';
    const jumpBtn = document.getElementById('salesPhotoJumpBtn');
    if (jumpBtn) jumpBtn.style.display = ok ? '' : 'none';
}

// 画面上部の「販売記録」ボタン: 下にあるアルバムの欄まで、途中の折りたたみを開きながら移動する
function jumpToSalesPhotos() {
    if (!salesPhotoAccess) return;
    const section = document.getElementById('salesPhotoSection');
    if (!section) return;
    // 外側から順に、閉じているものだけ見出しをクリックして開く（各見出しの既存処理をそのまま使う）
    [
        ['advisorGroupHeader', 'advisorGroupContent'],
        ['reportsGroupHeader', 'reportsGroupContent']
    ].forEach(([headerId, contentId]) => {
        const header = document.getElementById(headerId);
        const content = document.getElementById(contentId);
        if (header && content && content.classList.contains('collapsed')) header.click();
    });
    const content = document.getElementById('salesPhotoContent');
    const header = section.querySelector('.advisor-header');
    if (header && content && content.classList.contains('collapsed')) header.click();
    // 展開で高さが変わった後にスクロールする
    setTimeout(() => section.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
}

// ログイン確定後に呼ぶ。店長か、名簿（salesPhotoViewers）に載っている人にだけ欄を出す
function initSalesPhotoAccess() {
    if (!currentUser) { applySalesPhotoAccess(false); return Promise.resolve(false); }
    if (isSalesPhotoManager()) { applySalesPhotoAccess(true); return Promise.resolve(true); }
    const uid = currentUser.uid;
    return database.ref('salesPhotoViewers/' + uid).once('value')
        .then(snap => snap.val() === true)
        .catch(() => false) // ルール未反映などで読めない時は「見られない」扱い
        .then(ok => {
            // 確認中にログアウト・別ユーザーへ切り替わっていたら反映しない
            if (!currentUser || currentUser.uid !== uid) return false;
            applySalesPhotoAccess(ok);
            return ok;
        });
}

// ログアウト時の後始末。次にログインした人へ前の人の写真一覧を残さない
function resetSalesPhotos() {
    applySalesPhotoAccess(false);
    salesPhotoIndex = [];
    salesPhotoIndexLoaded = false;
    salesPhotoFilter = { kind: 'all', tag: '' };
    const content = document.getElementById('salesPhotoContent');
    const toggle = document.getElementById('salesPhotoToggle');
    if (content) { content.innerHTML = ''; content.classList.add('collapsed'); }
    if (toggle) { toggle.classList.add('collapsed'); toggle.textContent = '▼'; }
    document.querySelectorAll('.sales-photo-modal-overlay').forEach(m => m.remove());
}

function initSalesPhotoToggle() {
    const jumpBtn = document.getElementById('salesPhotoJumpBtn');
    if (jumpBtn) jumpBtn.onclick = jumpToSalesPhotos;
    const container = document.getElementById('salesPhotoSection');
    if (!container) return;
    const header = container.querySelector('.advisor-header');
    const toggle = document.getElementById('salesPhotoToggle');
    const content = document.getElementById('salesPhotoContent');
    if (!header || !toggle || !content) return;
    header.onclick = (e) => {
        e.stopPropagation();
        toggle.classList.toggle('collapsed');
        content.classList.toggle('collapsed');
        const opened = !content.classList.contains('collapsed');
        toggle.textContent = opened ? '▲' : '▼';
        // サムネイル付きの一覧はそれなりに重いので、この欄を開いた時に初めて取得する
        if (opened) {
            trackUsage('view_sales_photo');
            refreshSalesPhotos();
        }
    };
}

function refreshSalesPhotos(force = false) {
    if (!salesPhotoAccess) return Promise.resolve();
    if (salesPhotoIndexLoaded && !force) { renderSalesPhotos(); return Promise.resolve(); }
    renderSalesPhotos(); // 「読み込み中」を出す
    return database.ref('salesPhotoIndex').once('value').then(snap => {
        const data = snap.val() || {};
        salesPhotoIndex = Object.values(data)
            .filter(it => it && SALES_PHOTO_ID_PATTERN.test(it.id || '') && spParseDate(it.date));
        salesPhotoIndexLoaded = true;
        renderSalesPhotos();
    }).catch(err => {
        console.error('販売記録の取得に失敗:', err);
        const c = document.getElementById('salesPhotoContent');
        if (c) c.innerHTML = '<div class="no-reports-message">販売記録を読み込めませんでした。通信状態を確認して、開き直してください。</div>';
    });
}

// 画像を縮小して JPEG の dataURL にする
function compressImage(file, maxEdge, quality) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
            const w = Math.max(1, Math.round(img.naturalWidth * scale));
            const h = Math.max(1, Math.round(img.naturalHeight * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff'; // 透過画像が JPEG で黒くならないように
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('画像を読み込めませんでした'));
        };
        img.src = url;
    });
}

// 基準日の N 年前にあたる「同じ週」（月曜〜日曜）を返す。
// 同じ月日ではなく曜日が揃うよう、週の倍数だけ戻る（1年前 = 52週前 = 364日前）
function getLastYearSameWeek(date, yearsBack = 1) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - Math.round(365.2425 * yearsBack / 7) * 7);
    const start = getWeekStart(d);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { start, end };
}

function setSalesPhotoFilter(key, value) {
    salesPhotoFilter[key] = value;
    renderSalesPhotos();
}

// 1件の記録に入っている写真を、追加順の配列で返す。
// 1件1枚だった頃の記録（photos を持たず thumb / kind を記録に直接持つ）も同じ形に揃える。
// その頃の本体画像は salesPhotoData/{id}/image にあるので legacy で見分ける
function spPhotos(it) {
    const kindOf = k => (SALES_PHOTO_KINDS[k] ? k : 'screen');
    if (it && it.photos && typeof it.photos === 'object') {
        return Object.entries(it.photos)
            .filter(([pid, p]) => p && SALES_PHOTO_PID_PATTERN.test(pid))
            .map(([pid, p]) => ({ pid, kind: kindOf(p.kind), thumb: p.thumb, order: Number(p.order) || 0, legacy: p.legacy === true }))
            .sort((a, b) => a.order - b.order);
    }
    if (it && it.thumb) return [{ pid: 'main', kind: kindOf(it.kind), thumb: it.thumb, order: 0, legacy: true }];
    return [];
}

function spImagePath(id, photo) {
    return photo.legacy ? `salesPhotoData/${id}/image` : `salesPhotoData/${id}/images/${photo.pid}`;
}

function spNewPid() {
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// 本体用に縮小する。細かい模様の多い写真は大きくなりやすいので、その時だけ品質を落とす
async function spCompressFull(file) {
    const image = await compressImage(file, SALES_PHOTO_MAX_EDGE, 0.8);
    return image.length > 1400000 ? compressImage(file, SALES_PHOTO_MAX_EDGE, 0.6) : image;
}

function spCardHtml(it) {
    const photos = spPhotos(it);
    const thumb = spSafeImage(photos[0] && photos[0].thumb);
    const icons = Object.entries(SALES_PHOTO_KINDS)
        .filter(([k]) => photos.some(p => p.kind === k))
        .map(([, v]) => v.icon).join('');
    return `
        <button type="button" class="sales-photo-card" onclick="openSalesPhotoDetail('${it.id}')">
            <span class="sales-photo-card-thumb">
                ${thumb ? `<img src="${spEscape(thumb)}" alt="" loading="lazy">` : '<span class="sales-photo-noimg">画像なし</span>'}
                ${photos.length > 1 ? `<span class="sales-photo-count">${photos.length}枚</span>` : ''}
            </span>
            <span class="sales-photo-card-meta">${icons} ${spDateLabel(it.date)}</span>
            <span class="sales-photo-card-title">${spEscape(it.title)}</span>
        </button>`;
}

function renderSalesPhotos() {
    const c = document.getElementById('salesPhotoContent');
    if (!c) return;
    if (!salesPhotoAccess) { c.innerHTML = ''; return; }

    const toolbar = `
        <div class="sales-photo-toolbar">
            <button type="button" class="btn btn-primary" onclick="openAddSalesPhotoModal()">＋ 記録を追加</button>
            ${isSalesPhotoManager() ? '<button type="button" class="btn btn-secondary" onclick="openSalesPhotoViewersModal()">👥 見られる人を設定</button>' : ''}
        </div>`;

    if (!salesPhotoIndexLoaded) {
        c.innerHTML = toolbar + '<div class="no-reports-message">読み込み中...</div>';
        return;
    }
    if (salesPhotoIndex.length === 0) {
        c.innerHTML = toolbar + '<div class="no-reports-message">まだ記録がありません。売場と販売データの写真を1件にまとめて残しておくと、来年の同じ時期にここへ出てきます。</div>';
        return;
    }

    const allTags = [...new Set(salesPhotoIndex.flatMap(it => Array.isArray(it.tags) ? it.tags : []))]
        .sort((a, b) => a.localeCompare(b, 'ja'));
    if (salesPhotoFilter.tag && !allTags.includes(salesPhotoFilter.tag)) salesPhotoFilter.tag = '';

    const items = salesPhotoIndex
        .filter(it => salesPhotoFilter.kind === 'all' || spPhotos(it).some(p => p.kind === salesPhotoFilter.kind))
        .filter(it => !salesPhotoFilter.tag || (Array.isArray(it.tags) && it.tags.includes(salesPhotoFilter.tag)))
        .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)));

    const kindChip = (value, label) =>
        `<button type="button" class="sales-photo-chip ${salesPhotoFilter.kind === value ? 'active' : ''}" onclick="setSalesPhotoFilter('kind', '${value}')">${label}</button>`;
    const filters = `
        <div class="sales-photo-filters">
            ${kindChip('all', 'すべて')}
            ${Object.entries(SALES_PHOTO_KINDS).map(([k, v]) => kindChip(k, `${v.icon} ${v.name}あり`)).join('')}
            ${allTags.length ? `
                <select class="sales-photo-tag-select" onchange="setSalesPhotoFilter('tag', this.value)">
                    <option value="">タグ: すべて</option>
                    ${allTags.map(t => `<option value="${spEscape(t)}" ${salesPhotoFilter.tag === t ? 'selected' : ''}>${spEscape(t)}</option>`).join('')}
                </select>` : ''}
        </div>`;

    // 「去年の今ごろ」: 前年同週とその前後1週。2年前以降は記録がある年だけ出す
    const shortDate = d => `${d.getMonth() + 1}/${d.getDate()}`;
    let lookback = '';
    for (let n = 1; n <= 5; n++) {
        const { start, end } = getLastYearSameWeek(new Date(), n);
        const from = new Date(start);
        from.setDate(from.getDate() - 7);
        const to = new Date(end);
        to.setDate(to.getDate() + 7);
        const fromStr = formatDate(from);
        const toStr = formatDate(to);
        const hits = items.filter(it => it.date >= fromStr && it.date <= toStr);
        if (n > 1 && hits.length === 0) continue;
        lookback += `
            <div class="sales-photo-lookback">
                <h4 class="sales-photo-heading">⏪ ${n === 1 ? '去年' : n + '年前'}の今ごろ <span>${from.getFullYear()}年 ${shortDate(from)}〜${shortDate(to)}</span></h4>
                ${hits.length
                    ? `<div class="sales-photo-grid">${hits.map(spCardHtml).join('')}</div>`
                    : '<div class="sales-photo-empty">この時期の記録はまだありません。今年残した記録が、来年ここに出ます。</div>'}
            </div>`;
    }

    const byMonth = new Map();
    items.forEach(it => {
        const key = it.date.slice(0, 7);
        if (!byMonth.has(key)) byMonth.set(key, []);
        byMonth.get(key).push(it);
    });
    const months = [...byMonth.entries()].map(([key, list]) => `
        <h4 class="sales-photo-heading">${Number(key.slice(0, 4))}年${Number(key.slice(5, 7))}月 <span>${list.length}件</span></h4>
        <div class="sales-photo-grid">${list.map(spCardHtml).join('')}</div>`).join('');

    c.innerHTML = toolbar + filters + lookback
        + (items.length ? months : '<div class="no-reports-message">条件に合う記録がありません。</div>');
}

// 日付・タイトル・タグ・メモの入力欄（追加と編集で共通）。種類は写真ごとに持つのでここには無い
function spFieldsHtml(it) {
    const tags = (it && Array.isArray(it.tags)) ? it.tags.join(' ') : '';
    return `
        <div class="form-group">
            <label>いつのデータか <span class="required">*</span></label>
            <input type="date" name="date" value="${spEscape(it ? it.date : formatDate(new Date()))}" required>
        </div>
        <div class="form-group">
            <label>タイトル <span class="required">*</span></label>
            <input type="text" name="title" maxlength="60" value="${spEscape(it ? it.title : '')}" placeholder="例: クリスマスケーキ 12/24" required>
        </div>
        <div class="form-group">
            <label>タグ（空白か読点で区切る）</label>
            <input type="text" name="tags" value="${spEscape(tags)}" placeholder="例: クリスマス ケーキ 予約">
        </div>
        <div class="form-group">
            <label>メモ（来年の自分へ）</label>
            <textarea name="memo" rows="4" maxlength="2000" placeholder="例: 24日は15時で完売。来年は4号を+10、天気は雨だった">${spEscape(it ? it.memo : '')}</textarea>
        </div>`;
}

function spReadFields(form) {
    const fd = new FormData(form);
    return {
        date: String(fd.get('date') || ''),
        title: String(fd.get('title') || '').trim().slice(0, 60),
        tags: spParseTags(fd.get('tags')),
        memo: String(fd.get('memo') || '').trim().slice(0, 2000)
    };
}

function spOpenModal(innerHtml) {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay category-modal-overlay sales-photo-modal-overlay active';
    modal.innerHTML = innerHtml;
    // 入力途中の内容を誤タップで失わないよう、背景タップでは閉じない
    document.body.appendChild(modal);
    return modal;
}

// 写真を足すボタン（追加と詳細で共通）。種類ごとに「撮影」「選ぶ」を並べ、押した行の種類で写真が入る
function spPickerHtml() {
    return `
        <div class="sales-photo-pick">
            ${Object.entries(SALES_PHOTO_KINDS).map(([k, v]) => `
                <div class="sales-photo-pick-row">
                    <span class="sales-photo-pick-label">${v.icon} ${v.name}</span>
                    <button type="button" class="btn btn-primary" onclick="spPick(this, '${k}', 'cameraFile')">📷 撮影</button>
                    <button type="button" class="btn btn-secondary" onclick="spPick(this, '${k}', 'libraryFile')">🖼️ 選ぶ</button>
                </div>`).join('')}
        </div>
        <input type="file" name="cameraFile" accept="image/*" capture="environment" hidden onchange="spHandlePick(this)">
        <input type="file" name="libraryFile" accept="image/*" multiple hidden onchange="spHandlePick(this)">
        <p class="sales-photo-hint sales-photo-status"></p>`;
}

function spPick(button, kind, inputName) {
    const form = button.closest('form');
    if (form.dataset.busy) return;
    form._pickKind = kind;
    form.querySelector(`[name=${inputName}]`).click();
}

async function spHandlePick(input) {
    const files = Array.from(input.files || []);
    input.value = ''; // 同じ写真を選び直しても change が発火するように
    if (!files.length) return;
    const form = input.closest('form');
    const kind = SALES_PHOTO_KINDS[form._pickKind] ? form._pickKind : 'screen';
    // 詳細画面ではその場で記録へ足す。追加画面では「保存」まで手元に溜める
    if (form.dataset.mode === 'detail') return spAddPhotosToRecord(form, files, kind);

    form._pending = form._pending || [];
    for (const file of files) {
        if (form._pending.length >= SALES_PHOTO_MAX_PER_RECORD) {
            showToast(`1件に入れられる写真は${SALES_PHOTO_MAX_PER_RECORD}枚までです。`, 'error');
            break;
        }
        try {
            const thumb = await compressImage(file, SALES_PHOTO_THUMB_EDGE, 0.6);
            form._pending.push({ file, kind, thumb });
        } catch (err) {
            showToast('読み込めない画像がありました。別の写真でお試しください。', 'error');
        }
    }
    spRenderPending(form);
}

function spRenderPending(form) {
    const box = form.querySelector('.sales-photo-pending');
    const pending = form._pending || [];
    box.innerHTML = pending.map((p, i) => `
        <div class="sales-photo-tile">
            <img src="${spEscape(p.thumb)}" alt="">
            <span class="sales-photo-tile-kind">${SALES_PHOTO_KINDS[p.kind].icon} ${SALES_PHOTO_KINDS[p.kind].name}</span>
            <button type="button" class="sales-photo-tile-remove" title="この写真を外す" onclick="spRemovePending(this, ${i})">×</button>
        </div>`).join('');
}

function spRemovePending(button, index) {
    const form = button.closest('form');
    if (form.dataset.busy) return;
    form._pending.splice(index, 1);
    spRenderPending(form);
}

function openAddSalesPhotoModal() {
    if (!salesPhotoAccess) return;
    spOpenModal(`
        <div class="modal category-modal" style="max-width: 600px;">
            <div class="modal-header">
                <h2 class="modal-title">📸 販売記録を追加</h2>
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            </div>
            <form class="modal-body" data-mode="add" onsubmit="submitSalesPhoto(event, this)">
                <div class="form-group">
                    <label>写真 <span class="required">*</span></label>
                    <p class="sales-photo-hint">売場の写真と販売データの写真を、1件にまとめて入れられます（${SALES_PHOTO_MAX_PER_RECORD}枚まで）。</p>
                    <div class="sales-photo-pending"></div>
                    ${spPickerHtml()}
                </div>
                ${spFieldsHtml(null)}
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">キャンセル</button>
                    <button type="submit" class="btn btn-primary">保存</button>
                </div>
            </form>
        </div>`);
}

async function submitSalesPhoto(event, form) {
    event.preventDefault();
    if (form.dataset.busy) return;
    const pending = form._pending || [];
    if (!pending.length) {
        showToast('写真を撮影するか、選んでください。', 'error');
        return;
    }
    const fields = spReadFields(form);
    if (!spParseDate(fields.date) || !fields.title) {
        showToast('日付とタイトルを入力してください。', 'error');
        return;
    }

    const btn = form.querySelector('[type=submit]');
    form.dataset.busy = '1';
    btn.disabled = true;

    const id = 'sp-' + Date.now() + Math.random().toString(36).slice(2, 6);
    let dataWritten = false;
    try {
        // 本体 → 一覧の順に書く（一覧にあるのに本体が無い、という状態を作らないため）
        const photos = {};
        let totalBytes = 0;
        for (let i = 0; i < pending.length; i++) {
            btn.textContent = `保存中... (${i + 1}/${pending.length})`;
            const pid = spNewPid();
            const image = await spCompressFull(pending[i].file);
            await database.ref(`salesPhotoData/${id}/images/${pid}`).set(image);
            dataWritten = true;
            totalBytes += image.length;
            photos[pid] = { kind: pending[i].kind, thumb: pending[i].thumb, order: i };
        }
        const item = {
            id,
            ...fields,
            photos,
            createdBy: (currentUserData && (currentUserData.displayName || currentUserData.staffId)) || '',
            createdAt: new Date().toISOString()
        };
        await database.ref('salesPhotoIndex/' + id).set(item);

        salesPhotoIndex.push(item);
        trackUsage('add_sales_photo', fields.title);
        form.closest('.modal-overlay').remove();
        renderSalesPhotos();
        showToast(`保存しました（${pending.length}枚・約${Math.round(totalBytes / 1024)}KB）`);
    } catch (err) {
        console.error('販売記録の保存に失敗:', err);
        // 一覧に載らなかった本体画像を残さない（失敗しても害は容量だけなので結果は問わない）
        if (dataWritten) database.ref('salesPhotoData/' + id).remove().catch(() => {});
        showToast('保存に失敗しました。通信状態を確認して、もう一度お試しください。', 'error');
        delete form.dataset.busy;
        btn.disabled = false;
        btn.textContent = '保存';
    }
}

function openSalesPhotoDetail(id) {
    const it = salesPhotoIndex.find(x => x.id === id);
    if (!it || !salesPhotoAccess) return;
    const modal = spOpenModal(`
        <div class="modal category-modal" style="max-width: 720px;">
            <div class="modal-header">
                <h2 class="modal-title">📸 ${spEscape(it.title)}</h2>
                <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
            </div>
            <form class="modal-body" data-mode="detail" data-id="${it.id}" onsubmit="submitSalesPhotoEdit(event, this, '${it.id}')">
                <div class="sales-photo-gallery"></div>
                <div class="form-group">
                    <label>写真を足す</label>
                    ${spPickerHtml()}
                </div>
                ${spFieldsHtml(it)}
                <p class="sales-photo-hint">登録: ${spEscape(it.createdBy || '不明')}${it.createdAt ? ' ・ ' + spEscape(formatDateTime(it.createdAt)) : ''}</p>
                <div class="modal-actions">
                    <button type="button" class="btn btn-danger" onclick="deleteSalesPhoto('${it.id}', this)">記録ごと削除</button>
                    <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">閉じる</button>
                    <button type="submit" class="btn btn-primary">変更を保存</button>
                </div>
            </form>
        </div>`);
    spRenderGallery(modal, it);
}

// 詳細画面の写真一覧。種類ごとにまとめて縦に並べ、本体画像は1枚ずつ後から読み込む
function spRenderGallery(modal, it) {
    const gallery = modal.querySelector('.sales-photo-gallery');
    if (!gallery) return;
    const photos = spPhotos(it);
    gallery.innerHTML = (Object.entries(SALES_PHOTO_KINDS).map(([k, v]) => {
        const list = photos.filter(p => p.kind === k);
        if (!list.length) return '';
        return `
            <h4 class="sales-photo-heading">${v.icon} ${v.name} <span>${list.length}枚</span></h4>
            ${list.map(p => `
                <div class="sales-photo-viewer" data-pid="${p.pid}" onclick="this.classList.toggle('zoomed')">
                    <div class="no-reports-message">写真を読み込み中...</div>
                </div>
                <div class="sales-photo-viewer-actions">
                    <button type="button" class="sales-photo-link" onclick="deleteSalesPhotoImage('${it.id}', '${p.pid}', this)">この写真を削除</button>
                </div>`).join('')}`;
    }).join('') || '<div class="no-reports-message">写真がありません。</div>')
        + (photos.length ? '<p class="sales-photo-hint">写真をタップすると拡大・縮小できます</p>' : '');

    photos.forEach(p => {
        const viewer = gallery.querySelector(`.sales-photo-viewer[data-pid="${p.pid}"]`);
        database.ref(spImagePath(it.id, p)).once('value').then(snap => {
            if (!viewer.isConnected) return;
            const src = spSafeImage(snap.val());
            viewer.textContent = '';
            if (!src) {
                viewer.innerHTML = '<div class="no-reports-message">写真が見つかりませんでした。</div>';
                return;
            }
            const img = new Image();
            img.alt = `${it.title || ''}（${SALES_PHOTO_KINDS[p.kind].name}）`;
            img.src = src;
            viewer.appendChild(img);
        }).catch(err => {
            console.error('販売記録の写真取得に失敗:', err);
            if (viewer.isConnected) viewer.innerHTML = '<div class="no-reports-message">写真を読み込めませんでした。通信状態を確認してください。</div>';
        });
    });
}

// 記録の photos を保存用の形にする（1件1枚だった頃の記録は、ここで初めて photos を持つ）
function spPhotosToStore(photos) {
    const out = {};
    photos.forEach(p => {
        out[p.pid] = { kind: p.kind, thumb: p.thumb, order: p.order };
        if (p.legacy) out[p.pid].legacy = true;
    });
    return out;
}

// 詳細画面から、既にある記録へ写真を足す（選んだその場で保存する）
async function spAddPhotosToRecord(form, files, kind) {
    const id = form.dataset.id;
    const it = salesPhotoIndex.find(x => x.id === id);
    if (!it || form.dataset.busy) return;
    const status = form.querySelector('.sales-photo-status');
    form.dataset.busy = '1';
    let added = 0;
    try {
        for (const file of files) {
            const photos = spPhotos(it);
            if (photos.length >= SALES_PHOTO_MAX_PER_RECORD) {
                showToast(`1件に入れられる写真は${SALES_PHOTO_MAX_PER_RECORD}枚までです。`, 'error');
                break;
            }
            status.textContent = `写真を追加中... (${added + 1}/${files.length})`;
            const thumb = await compressImage(file, SALES_PHOTO_THUMB_EDGE, 0.6);
            const image = await spCompressFull(file);
            const pid = spNewPid();
            const entry = { kind, thumb, order: photos.reduce((m, p) => Math.max(m, p.order), -1) + 1 };
            await database.ref(`salesPhotoData/${id}/images/${pid}`).set(image);
            try {
                if (it.photos && typeof it.photos === 'object') {
                    await database.ref(`salesPhotoIndex/${id}/photos/${pid}`).set(entry);
                    it.photos[pid] = entry;
                } else {
                    // 1件1枚だった頃の記録: 元の1枚も含めた photos をまとめて書く
                    const all = spPhotosToStore(photos);
                    all[pid] = entry;
                    await database.ref(`salesPhotoIndex/${id}/photos`).set(all);
                    it.photos = all;
                }
            } catch (err) {
                database.ref(`salesPhotoData/${id}/images/${pid}`).remove().catch(() => {});
                throw err;
            }
            added++;
        }
        if (added) {
            trackUsage('edit_sales_photo', it.title);
            showToast(`写真を${added}枚追加しました`);
        }
    } catch (err) {
        console.error('販売記録への写真追加に失敗:', err);
        showToast(added ? `${added}枚は追加できましたが、残りは失敗しました。もう一度お試しください。` : '写真を追加できませんでした。通信状態を確認して、もう一度お試しください。', 'error');
    } finally {
        delete form.dataset.busy;
        status.textContent = '';
        const modal = form.closest('.modal-overlay');
        if (modal && modal.isConnected) spRenderGallery(modal, it);
        renderSalesPhotos();
    }
}

function deleteSalesPhotoImage(id, pid, button) {
    const it = salesPhotoIndex.find(x => x.id === id);
    const form = button.closest('form');
    if (!it || form.dataset.busy) return;
    const photos = spPhotos(it);
    const photo = photos.find(p => p.pid === pid);
    if (!photo) return;
    if (photos.length <= 1) {
        showToast('最後の1枚は外せません。不要なら「記録ごと削除」を使ってください。', 'error');
        return;
    }
    if (!confirm('この写真を削除しますか？\n元に戻せません。')) return;
    form.dataset.busy = '1';
    // 一覧 → 本体の順に消す（途中で失敗しても、一覧に出るのに開けない写真は作らない）
    database.ref(`salesPhotoIndex/${id}/photos/${pid}`).remove()
        .then(() => {
            delete it.photos[pid];
            return database.ref(spImagePath(id, photo)).remove();
        })
        .then(() => {
            trackUsage('edit_sales_photo', it.title);
            showToast('写真を削除しました');
        })
        .catch(err => {
            console.error('販売記録の写真削除に失敗:', err);
            showToast('削除に失敗しました。通信状態を確認して、もう一度お試しください。', 'error');
        })
        .then(() => {
            delete form.dataset.busy;
            const modal = form.closest('.modal-overlay');
            if (modal && modal.isConnected) spRenderGallery(modal, it);
            renderSalesPhotos();
        });
}

function submitSalesPhotoEdit(event, form, id) {
    event.preventDefault();
    const it = salesPhotoIndex.find(x => x.id === id);
    if (!it || form.dataset.busy) return;
    const fields = spReadFields(form);
    if (!spParseDate(fields.date) || !fields.title) {
        showToast('日付とタイトルを入力してください。', 'error');
        return;
    }
    const changes = { ...fields, updatedAt: new Date().toISOString() };
    database.ref('salesPhotoIndex/' + id).update(changes).then(() => {
        Object.assign(it, changes);
        trackUsage('edit_sales_photo', fields.title);
        form.closest('.modal-overlay').remove();
        renderSalesPhotos();
        showToast('変更を保存しました');
    }).catch(err => {
        console.error('販売記録の更新に失敗:', err);
        showToast('保存に失敗しました。通信状態を確認して、もう一度お試しください。', 'error');
    });
}

function deleteSalesPhoto(id, button) {
    const it = salesPhotoIndex.find(x => x.id === id);
    if (!it || button.closest('form').dataset.busy) return;
    if (!confirm(`「${it.title}」を削除しますか？\n入っている写真もすべて消え、元に戻せません。`)) return;
    // 一覧 → 本体の順に消す（途中で失敗しても、一覧に出るのに開けない状態にはしない）
    database.ref('salesPhotoIndex/' + id).remove()
        .then(() => database.ref('salesPhotoData/' + id).remove())
        .then(() => {
            salesPhotoIndex = salesPhotoIndex.filter(x => x.id !== id);
            trackUsage('delete_sales_photo', it.title);
            button.closest('.modal-overlay').remove();
            renderSalesPhotos();
            showToast('削除しました');
        }).catch(err => {
            console.error('販売記録の削除に失敗:', err);
            showToast('削除に失敗しました。通信状態を確認して、もう一度お試しください。', 'error');
            refreshSalesPhotos(true);
        });
}

// 店長専用: 販売記録アルバムを見られる人（発注担当者）を選ぶ
function openSalesPhotoViewersModal() {
    if (!isSalesPhotoManager()) return;
    Promise.all([
        database.ref('users').once('value'),
        database.ref('salesPhotoViewers').once('value')
    ]).then(([usersSnap, viewersSnap]) => {
        const viewers = viewersSnap.val() || {};
        const users = Object.entries(usersSnap.val() || {})
            .filter(([uid, u]) => u && /^[A-Za-z0-9_-]+$/.test(uid) && uid !== currentUser.uid && (u.status || 'approved') === 'approved')
            .map(([uid, u]) => ({ uid, name: u.displayName || u.employeeName || '', staffId: String(u.staffId || '') }))
            .sort((a, b) => a.staffId.localeCompare(b.staffId, 'ja', { numeric: true }));
        spOpenModal(`
            <div class="modal category-modal" style="max-width: 480px;">
                <div class="modal-header">
                    <h2 class="modal-title">👥 販売記録を見られる人</h2>
                    <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
                </div>
                <form class="modal-body" onsubmit="submitSalesPhotoViewers(event, this)">
                    <p class="sales-photo-hint">チェックを付けた人だけが、販売記録アルバムを見たり写真を追加したりできます。店長は常に見られます。</p>
                    <div class="sales-photo-viewer-list">
                        ${users.length ? users.map(u => `
                            <label class="category-checkbox-label">
                                <input type="checkbox" name="viewer" value="${spEscape(u.uid)}" ${viewers[u.uid] === true ? 'checked' : ''}>
                                <span>${spEscape(u.staffId)} ${spEscape(u.name)}</span>
                            </label>`).join('') : '<div class="no-reports-message">承認済みのスタッフがいません。</div>'}
                    </div>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">キャンセル</button>
                        <button type="submit" class="btn btn-primary">保存</button>
                    </div>
                </form>
            </div>`);
    }).catch(err => {
        console.error('閲覧者名簿の取得に失敗:', err);
        showToast('名簿を読み込めませんでした。通信状態を確認してください。', 'error');
    });
}

function submitSalesPhotoViewers(event, form) {
    event.preventDefault();
    const viewers = {};
    new FormData(form).getAll('viewer').forEach(uid => {
        if (/^[A-Za-z0-9_-]+$/.test(uid)) viewers[uid] = true;
    });
    // 名簿を書けるのは店長だけ（ルールで制限）なので、ここは丸ごと置き換えてよい
    database.ref('salesPhotoViewers').set(viewers).then(() => {
        form.closest('.modal-overlay').remove();
        showToast(`見られる人を${Object.keys(viewers).length}人に設定しました`);
    }).catch(err => {
        console.error('閲覧者名簿の保存に失敗:', err);
        showToast('保存に失敗しました。通信状態を確認して、もう一度お試しください。', 'error');
    });
}


// ========================================
// 人件費集計（店長と担当者専用）
// ----------------------------------------
// - シフト表の予定（固定シフト・単日上書き・交代・承認済みの休日／有給／半休を反映）から、
//   日ごとの人件費を計算する。打刻の実績ではない
// - 時給データは wages/{従業員id} に置く。読めるのは LABOR_COST_STAFF_IDS の人だけで、
//   画面で隠すだけでなく firebase_rules.json の wages でも守っている。
//   PIN で管理者モードに入っただけの人には見えない
// - 従業員データ（employees）は全員が読めるので、時給をそちらに足してはいけない
// - 時給は常時購読しない。タブを開いた時に1回読み、保存は変更した人のぶんだけ書く
// - 日々の売上（税抜）は dailySales/{YYYY-MM-DD} に置く。読み書きできる人は wages と同じ。
//   こちらはタブを開いてからログアウトまで購読し、別の端末で入れた値がすぐ出るようにする。
//   保存は1日ぶんずつ書く（全件上書きの saveToFirebase は使わない）
// - 夜勤は開始日の人件費に入れる（休憩と8時間超の判定を1勤務単位で行うため）
// ========================================
const LABOR_NIGHT_RATE = 0.25;        // 深夜（22時〜翌5時）の割増率
const LABOR_OVERTIME_RATE = 0.25;     // 残業の割増率
const LABOR_OVERTIME_AFTER_MIN = 480; // 1日の実働がこの分数を超えたぶんが残業
const LABOR_BREAK_FROM_MIN = 360;     // 勤務がこの分数を超えたら休憩を引く
const LABOR_PERIOD_START_DAY = 16;    // 集計期間は毎月この日から翌月の前日まで（15日締め）
const LABOR_KEY_PATTERN = /^[A-Za-z0-9_-]+$/;

let laborWages = null;      // { 従業員id: { type, amount, breakMinutes } }。未読み込みは null
let laborWagesLoading = false;
// 集計期間の区切り方。'calendar' = 1日〜月末（売上の締め）、'payroll' = 16日〜翌月15日（給与の締め）
let laborPeriodMode = 'calendar';
let laborMonth = null;      // 表示中の期間が始まる月 { year, month }（month は 0〜11）。calendar はその月、payroll はその月の16日〜翌月15日
let laborOpenDate = '';     // 内訳を開いている日
let laborSales = null;      // { 'YYYY-MM-DD': { amount, updatedAt, updatedBy } }。未読み込みは null
let laborSalesRef = null;   // dailySales の購読。ログアウトで外す

const LABOR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LABOR_SALES_MAX = 100000000;

function isLaborCostManager() {
    return LABOR_COST_STAFF_IDS.includes(getCurrentStaffId() || '');
}

// ログイン確定後に呼ぶ。店長と担当者の時だけ管理者メニューに「人件費」を出す
function applyLaborCostAccess() {
    const btn = document.getElementById('laborCostTabBtn');
    if (btn) btn.style.display = isLaborCostManager() ? '' : 'none';
    // シフト表の日付の下にも人件費を出すので、タブを開く前に読んでおく
    if (isLaborCostManager()) {
        if (laborWages === null) loadLaborWages();
        if (laborSales === null) startLaborSalesWatch();
        startShiftDraftWatch();
    }
}

// シフト表（ガントチャート）の人件費表示を描き直す。店長と担当者の時だけ
function laborRefreshGantt() {
    if (isLaborCostManager()) scheduleRender(['main']);
}

// シフトをタップした時の詳細に、その人の賃金とその日の給与を出す。
// 見せられない時（権限なし・スタッフ表示・時給未読み込み）は行ごと隠す
function laborFillPopover(name, s) {
    const wageRow = document.getElementById('popoverWageRow');
    const payRow = document.getElementById('popoverPayRow');
    if (!wageRow || !payRow) return;
    wageRow.style.display = 'none';
    payRow.style.display = 'none';
    try {
        if (!state.isAdmin || !isLaborCostManager() || !laborWages || laborWages.__error || !name) return;
        const emp = state.employees.find(e => e.name === name);
        const wage = (emp && laborWages[emp.id]) || null;
        let wageText = '未登録';
        if (wage && wage.type === 'excluded') wageText = '除外（人件費に入れない）';
        else if (wage && wage.type === 'monthly' && wage.amount > 0) wageText = `月給 ${laborYen(wage.amount)}`;
        else if (wage && wage.amount > 0) wageText = `時給 ${laborYen(wage.amount)}`;
        if (wage && wage.type !== 'excluded' && wage.transport > 0) wageText += ` ＋ 交通費 ${laborYen(wage.transport)}/回`;
        document.getElementById('popoverWage').textContent = wageText;
        wageRow.style.display = 'flex';
        if (s.isDayOff || !s.date || (wage && wage.type === 'excluded')) return;

        // 夜勤は開始日に計上しているので、翌日に続くバーは前日のぶんを見る
        let dateStr = s.date;
        if (s.isOvernightContinuation) {
            const d = spParseDate(dateStr);
            d.setDate(d.getDate() - 1);
            dateStr = formatDate(d);
        }
        const d = spParseDate(dateStr);
        const back = (laborPeriodMode === 'payroll' && d.getDate() < LABOR_PERIOD_START_DAY) ? 1 : 0;
        const first = new Date(d.getFullYear(), d.getMonth() - back, 1);
        const range = laborPeriodRange({ year: first.getFullYear(), month: first.getMonth() });
        const result = calcPeriodLabor(range.start, range.end, laborWages, state.employees, buildShiftIndex());
        const day = result.days.find(x => x.date === dateStr);
        const entry = day && day.entries.find(e => e.name === name && !e.leave && !e.fixed);
        if (!entry) return;
        const parts = [`実働 ${laborDuration(entry.workMin)}`];
        if (entry.breakMin > 0) parts.push(`休憩 ${laborDuration(entry.breakMin)}`);
        if (entry.nightMin > 0) parts.push(`深夜 ${laborDuration(entry.nightMin)}`);
        if (entry.overtimeMin > 0) parts.push(`残業 ${laborDuration(entry.overtimeMin)}`);
        if (entry.transport > 0) parts.push(`交通費 ${laborYen(entry.transport)}`);
        const note = entry.type === 'monthly' ? '（月給の日割り）' : (s.isOvernightContinuation ? '（前日開始の夜勤ぶん）' : '');
        document.getElementById('popoverPay').textContent = `${laborYen(entry.cost + entry.transport)}${note} ／ ${parts.join('・')}`;
        payRow.style.display = 'flex';
    } catch (err) {
        console.error('シフト詳細の賃金表示に失敗:', err);
    }
}

// シフト表の日付の下に出す、その日の人件費と売上。出せない時は null。
// 他の従業員に画面を見せる時はスタッフ表示に切り替えれば消える
function laborGanttDay(dateStr, index, cache) {
    try {
        if (!state.isAdmin || !isLaborCostManager() || !laborWages || laborWages.__error) return null;
        const d = spParseDate(dateStr);
        const back = (laborPeriodMode === 'payroll' && d.getDate() < LABOR_PERIOD_START_DAY) ? 1 : 0;
        const first = new Date(d.getFullYear(), d.getMonth() - back, 1);
        const key = `${first.getFullYear()}-${first.getMonth()}`;
        if (!cache.has(key)) {
            const range = laborPeriodRange({ year: first.getFullYear(), month: first.getMonth() });
            const result = calcPeriodLabor(range.start, range.end, laborWages, state.employees, index);
            cache.set(key, new Map(result.days.map(day => [day.date, day.cost])));
        }
        const cost = cache.get(key).get(dateStr);
        if (cost === undefined) return null;
        const salesOk = laborSales && !laborSales.__error;
        const sales = salesOk ? laborSalesAmount(laborSales, dateStr) : null;
        const waste = salesOk ? laborWasteAmount(laborSales, dateStr) : null;
        const wasteMonth = salesOk ? laborWasteMonth(laborSales, dateStr) : { total: 0, count: 0, avg: 0 };
        return { cost, sales, waste, wasteMonth };
    } catch (err) {
        console.error('シフト表の人件費表示に失敗:', err);
        return null;
    }
}

// ログアウト時の後始末。次にログインした人へ時給を残さない
function resetLaborCost() {
    laborWages = null;
    laborWagesLoading = false;
    laborOpenDate = '';
    if (laborSalesRef) { laborSalesRef.off(); laborSalesRef = null; }
    laborSales = null;
    laborPeriodMode = 'calendar';
    resetShiftDraft();
    const btn = document.getElementById('laborCostTabBtn');
    if (btn) { btn.style.display = 'none'; btn.classList.remove('active'); }
    if (state.activeAdminTab === 'laborCost') {
        state.activeAdminTab = 'shiftChanges';
        const first = document.querySelector('.admin-tab[data-tab="shiftChanges"]');
        if (first) first.classList.add('active');
    }
}

// ---- 計算（画面に触らない） ----

function laborOverlap(a, b, c, d) {
    return Math.max(0, Math.min(b, d) - Math.max(a, c));
}

// 深夜帯にかかる分数。区間は開始日0時からの分で、翌日ぶんは1440以上になる
function laborNightMinutes(start, end) {
    return laborOverlap(start, end, 0, 300)        // 当日 0時〜5時
        + laborOverlap(start, end, 1320, 1740)     // 当日22時〜翌5時
        + laborOverlap(start, end, 2760, 3180);    // 翌日22時〜
}

// 法定の休憩: 6時間を超えたら45分、休憩45分を引いても実働が8時間を超える長さなら60分
function laborLegalBreak(spanMin) {
    if (spanMin <= LABOR_BREAK_FROM_MIN) return 0;
    if (spanMin - 45 <= 480) return 45;
    return 60;
}

// 1人の1日ぶん。span は拘束時間、breakMinutes が null なら法定どおり。
// 従業員ごとの休憩の指定は、6時間を超える勤務にだけ使う。
// 休憩を取った時刻は分からないので、日中と深夜に同じ割合で引く
function calcLaborDay(spanMin, nightSpanMin, breakMinutes) {
    let breakMin = 0;
    if (spanMin > LABOR_BREAK_FROM_MIN) {
        breakMin = (breakMinutes == null) ? laborLegalBreak(spanMin) : breakMinutes;
    }
    breakMin = Math.max(0, Math.min(breakMin, spanMin));
    const workMin = spanMin - breakMin;
    const nightMin = spanMin > 0 ? nightSpanMin * (workMin / spanMin) : 0;
    const overtimeMin = Math.max(0, workMin - LABOR_OVERTIME_AFTER_MIN);
    return { spanMin, breakMin, workMin, nightMin, overtimeMin };
}

function calcHourlyCost(day, hourly) {
    const paidMin = day.workMin + day.nightMin * LABOR_NIGHT_RATE + day.overtimeMin * LABOR_OVERTIME_RATE;
    return Math.round(hourly * paidMin / 60);
}

// その日に始まる勤務を、名前ごとの区間（分）にまとめる。
// 夜勤の翌日継続分と休日上書きは除き、承認済みの半休の時間帯を差し引く
function laborWorkOnDate(dateStr, index) {
    const byName = new Map();
    const halfOffs = index.approvedHolidays.filter(h => h.halfDayType && h.startDate === dateStr);
    collectDayShifts(dateStr, index).forEach(s => {
        if (s.isOvernightContinuation || s.isDayOff) return;
        const start = Math.round(Number(s.startHour) * 60);
        let end = Math.round(Number(s.endHour) * 60);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return;
        if (s.overnight || end < start) end += 1440;
        if (end <= start) return;
        let parts = [[start, end]];
        halfOffs.filter(h => h.name === s.name).forEach(h => {
            const offStart = Number(h.startHour) * 60;
            const offEnd = Number(h.endHour) * 60;
            if (!(offEnd > offStart)) return;
            parts = parts.flatMap(([a, b]) => {
                if (offEnd <= a || offStart >= b) return [[a, b]];
                const rest = [];
                if (offStart > a) rest.push([a, offStart]);
                if (offEnd < b) rest.push([offEnd, b]);
                return rest;
            });
        });
        if (parts.length === 0) return;
        if (!byName.has(s.name)) byName.set(s.name, []);
        byName.get(s.name).push(...parts);
    });
    return byName;
}

// その日に始まる承認済みの有給を、名前ごとの区間（分）にまとめる。
// 有給は「予定していた勤務を働いたものとして」賃金を計上するので、申請に残っている勤務時間を使う。
// 時間の記録が無い古い申請は金額を出せないため unknown に名前を入れる
function laborLeaveOnDate(dateStr, index) {
    const byName = new Map();
    const unknown = [];
    index.approvedLeaves.forEach(l => {
        if (!(dateStr >= l.startDate && dateStr <= l.endDate)) return;
        const hasTimes = l.shiftTimes && Object.keys(l.shiftTimes).length > 0;
        const hasSelected = l.selectedShifts && l.selectedShifts.length > 0;
        let slots = [];
        if (hasTimes) {
            if (l.shiftTimes[dateStr]) slots = [l.shiftTimes[dateStr]];
        } else if (hasSelected) {
            slots = l.selectedShifts.filter(x => x.date === dateStr);
        } else {
            unknown.push(l.name);
            return;
        }
        slots.forEach(t => {
            const start = Math.round(Number(t.startHour) * 60);
            let end = Math.round(Number(t.endHour) * 60);
            if (!Number.isFinite(start) || !Number.isFinite(end)) { unknown.push(l.name); return; }
            if (t.overnight || end < start) end += 1440;
            if (end <= start) return;
            if (!byName.has(l.name)) byName.set(l.name, []);
            byName.get(l.name).push([start, end]);
        });
    });
    return { byName, unknown };
}

// 集計期間（開始日〜終了日の両端を含む）を計算する。月給はこの期間の出勤日に割り振る
function calcPeriodLabor(startDate, endDate, wages, employees, index) {
    const empByName = new Map();
    employees.forEach(e => { if (!empByName.has(e.name)) empByName.set(e.name, e); });

    const days = [];
    const unregistered = new Set();
    const excluded = new Set();
    const leaveUnknown = new Set();
    const monthlyEntries = new Map(); // 名前 → その月の出勤日・有給日の明細

    for (let cur = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()); cur <= endDate; cur.setDate(cur.getDate() + 1)) {
        const dateStr = formatDate(cur);
        const entries = [];
        const addEntry = (parts, name, isLeave) => {
            const emp = empByName.get(name);
            const wage = (emp && wages[emp.id]) || null;
            if (wage && wage.type === 'excluded') { excluded.add(name); return; }
            const span = parts.reduce((sum, [a, b]) => sum + (b - a), 0);
            const night = parts.reduce((sum, [a, b]) => sum + laborNightMinutes(a, b), 0);
            const breakMinutes = (wage && Number.isFinite(wage.breakMinutes)) ? wage.breakMinutes : null;
            // 交通費は出勤1回ごと。有給の日には付けない
            const transport = (!isLeave && wage && wage.transport > 0) ? wage.transport : 0;
            const entry = { name, ...calcLaborDay(span, night, breakMinutes), cost: 0, transport, type: 'none', leave: isLeave };
            if (wage && wage.type === 'monthly' && wage.amount > 0) {
                entry.type = 'monthly';
                entry.overtimeMin = 0;
                if (!monthlyEntries.has(name)) monthlyEntries.set(name, { amount: wage.amount, list: [] });
                monthlyEntries.get(name).list.push(entry);
            } else if (wage && wage.type === 'hourly' && wage.amount > 0) {
                entry.type = 'hourly';
                entry.cost = calcHourlyCost(entry, wage.amount);
            } else {
                unregistered.add(name);
            }
            entries.push(entry);
        };
        laborWorkOnDate(dateStr, index).forEach((parts, name) => addEntry(parts, name, false));
        const leave = laborLeaveOnDate(dateStr, index);
        leave.byName.forEach((parts, name) => addEntry(parts, name, true));
        leave.unknown.forEach(name => {
            const emp = empByName.get(name);
            if (emp && wages[emp.id] && wages[emp.id].type === 'excluded') return;
            leaveUnknown.add(name);
        });
        entries.sort((a, b) => a.name.localeCompare(b.name, 'ja') || (a.leave ? 1 : 0) - (b.leave ? 1 : 0));
        days.push({ date: dateStr, entries });
    }

    // 月給なのにこの期間にシフトが1本も無い人も、月給は満額かかる。
    // 日別の表と人件費率に乗るよう、期間の全日に「固定」の明細として置く（人数と労働時間には数えない）
    const seenMonthly = new Set();
    employees.forEach(e => {
        const wage = wages[e.id];
        if (!wage || wage.type !== 'monthly' || !(wage.amount > 0)) return;
        if (empByName.get(e.name) !== e || monthlyEntries.has(e.name) || seenMonthly.has(e.name)) return;
        seenMonthly.add(e.name);
        const list = days.map(day => {
            const entry = { name: e.name, spanMin: 0, breakMin: 0, workMin: 0, nightMin: 0, overtimeMin: 0, cost: 0, transport: 0, type: 'monthly', leave: false, fixed: true };
            day.entries.push(entry);
            return entry;
        });
        if (list.length) monthlyEntries.set(e.name, { amount: wage.amount, list });
    });

    // 月給は出勤日（有給の日も含む）に均等に割り、端数は最後の出勤日に寄せて月合計を月給に一致させる
    let monthlyTotal = 0;
    monthlyEntries.forEach(({ amount }) => { monthlyTotal += amount; });
    monthlyEntries.forEach(({ amount, list }) => {
        const per = Math.floor(amount / list.length);
        list.forEach(e => { e.cost = per; });
        list[list.length - 1].cost = amount - per * (list.length - 1);
    });

    // 月給でシフトが無い人（全日に均等割りで置いた人）
    const monthlyNoShift = [...seenMonthly];

    let totalCost = 0;
    let totalWorkMin = 0;
    days.forEach(day => {
        day.cost = day.entries.reduce((sum, e) => sum + e.cost + e.transport, 0);
        // 労働時間と人数は実際に働くぶんだけ。有給は金額にだけ入れる
        day.workMin = day.entries.reduce((sum, e) => sum + (e.leave ? 0 : e.workMin), 0);
        day.people = day.entries.filter(e => !e.leave && !e.fixed).length;
        day.leaveCount = day.entries.filter(e => e.leave).length;
        totalCost += day.cost;
        totalWorkMin += day.workMin;
    });

    return {
        days, totalCost, totalWorkMin, monthlyTotal,
        unregistered: [...unregistered], excluded: [...excluded], leaveUnknown: [...leaveUnknown], monthlyNoShift
    };
}

// 期間の明細を人ごとにまとめる。手元の給与計算と一人ずつ見比べるための表に使う。
// 出勤・時間・交通費・past は cutoff（その日を含む）までのぶん、total は期間全体（予定込み）
function laborPersonTotals(days, cutoff) {
    const people = new Map();
    days.forEach(day => {
        day.entries.forEach(e => {
            if (!people.has(e.name)) {
                people.set(e.name, { name: e.name, type: e.type, shifts: 0, leaves: 0, workMin: 0, nightMin: 0, transport: 0, past: 0, total: 0 });
            }
            const p = people.get(e.name);
            const amount = e.cost + e.transport;
            p.total += amount;
            // 月給は日割りにせず、途中までの累計にも満額で入れる
            if (e.type === 'monthly') p.past += e.cost;
            if (day.date > cutoff) return;
            p.past += e.type === 'monthly' ? e.transport : amount;
            p.transport += e.transport;
            if (e.fixed) return;
            if (e.leave) { p.leaves++; return; }
            p.shifts++;
            p.workMin += e.workMin;
            p.nightMin += e.nightMin;
        });
    });
    return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}

// ---- 画面 ----

function laborYen(n) {
    return '¥' + Math.round(n).toLocaleString('ja-JP');
}

function laborDuration(min) {
    const m = Math.round(min);
    if (m <= 0) return '—';
    const h = Math.floor(m / 60);
    const rest = m % 60;
    if (h === 0) return `${rest}分`;
    return rest ? `${h}時間${rest}分` : `${h}時間`;
}

function laborShiftMonth(delta) {
    if (!laborMonth) return;
    const d = new Date(laborMonth.year, laborMonth.month + delta, 1);
    laborMonth = { year: d.getFullYear(), month: d.getMonth() };
    laborOpenDate = '';
    renderAdminPanel();
}

// 今日を含む期間が始まる月。15日までは前月16日からの期間に入る
function laborCurrentPeriodMonth() {
    const now = new Date();
    const back = (laborPeriodMode === 'payroll' && now.getDate() < LABOR_PERIOD_START_DAY) ? 1 : 0;
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    return { year: d.getFullYear(), month: d.getMonth() };
}

function laborPeriodRange(m) {
    if (laborPeriodMode !== 'payroll') {
        return { start: new Date(m.year, m.month, 1), end: new Date(m.year, m.month + 1, 0) };
    }
    return {
        start: new Date(m.year, m.month, LABOR_PERIOD_START_DAY),
        end: new Date(m.year, m.month + 1, LABOR_PERIOD_START_DAY - 1)
    };
}

// 区切り方を切り替え、今日を含む期間を出す
function laborSetPeriodMode(mode) {
    const next = mode === 'payroll' ? 'payroll' : 'calendar';
    if (next === laborPeriodMode) return;
    laborPeriodMode = next;
    laborMonth = laborCurrentPeriodMonth();
    laborOpenDate = '';
    laborRefreshGantt();
    renderAdminPanel();
}

function laborThisMonth() {
    laborMonth = laborCurrentPeriodMonth();
    laborOpenDate = '';
    renderAdminPanel();
}

function laborToggleDay(dateStr) {
    laborOpenDate = (laborOpenDate === dateStr) ? '' : dateStr;
    renderAdminPanel();
}

function loadLaborWages() {
    if (laborWagesLoading || !currentUser) return;
    laborWagesLoading = true;
    const uid = currentUser.uid;
    database.ref('wages').once('value')
        .then(snap => {
            // 読み込み中にログアウト・別ユーザーへ切り替わっていたら捨てる
            if (!currentUser || currentUser.uid !== uid || !isLaborCostManager()) return;
            laborWages = snap.val() || {};
        })
        .catch(err => {
            console.error('時給データの読み込みに失敗:', err);
            if (currentUser && currentUser.uid === uid) laborWages = { __error: true };
        })
        .then(() => {
            laborWagesLoading = false;
            laborRefreshGantt();
            if (state.activeAdminTab === 'laborCost') renderAdminPanel();
        });
}

// ---- 売上と人件費率 ----

// その日の売上（税抜）。未入力・0 は null
function laborSalesAmount(sales, dateStr) {
    const item = sales && sales[dateStr];
    const amount = item ? Number(item.amount) : NaN;
    return Number.isFinite(amount) && amount > 0 ? amount : null;
}

// 人件費 ÷ 売上。売上が無い時は「—」
function laborRatioText(cost, sales) {
    if (!(sales > 0)) return '—';
    return (cost / sales * 100).toFixed(1) + '%';
}

// 売上を入れた日だけで合計する。未入力の日の人件費を混ぜると率が実際より高く出るため
// rows: [{ cost, sales }]（sales は未入力なら null）
function laborSalesSummary(rows) {
    const sum = { sales: 0, cost: 0, count: 0 };
    rows.forEach(r => {
        if (!(r.sales > 0)) return;
        sum.sales += r.sales;
        sum.cost += r.cost;
        sum.count++;
    });
    return sum;
}

// dailySales を購読する。別の端末で入れた売上もすぐ画面に出る
function startLaborSalesWatch() {
    if (laborSalesRef || !currentUser) return;
    const uid = currentUser.uid;
    const ref = database.ref('dailySales');
    laborSalesRef = ref;
    ref.on('value', snap => {
        // 購読中にログアウト・別ユーザーへ切り替わっていたら捨てる
        if (laborSalesRef !== ref || !currentUser || currentUser.uid !== uid || !isLaborCostManager()) return;
        const first = laborSales === null || !!laborSales.__error;
        laborSales = snap.val() || {};
        laborRefreshGantt();
        if (state.activeAdminTab !== 'laborCost') return;
        // 入力中の欄を壊さないよう、表ができていれば数字だけ書き換える
        if (first || !document.querySelector('.labor-sales-input')) renderAdminPanel();
        else laborSyncSalesInputs();
    }, err => {
        console.error('売上データの読み込みに失敗:', err);
        if (laborSalesRef !== ref) return;
        laborSales = { __error: true };
        if (state.activeAdminTab === 'laborCost') renderAdminPanel();
    });
}

// その日の廃棄金額（税抜）。未入力・0 は null
function laborWasteAmount(sales, dateStr) {
    const item = sales && sales[dateStr];
    const waste = item ? Number(item.waste) : NaN;
    return Number.isFinite(waste) && waste > 0 ? waste : null;
}

// 廃棄の合計・入力した日数・1日平均。values は各日の廃棄（未入力は null）
function laborWasteSummary(values) {
    const sum = { total: 0, count: 0, avg: 0 };
    values.forEach(v => { if (v > 0) { sum.total += v; sum.count++; } });
    sum.avg = sum.count ? sum.total / sum.count : 0;
    return sum;
}

// その日が入る暦月（1日〜月末）の廃棄の合計と平均。売上と廃棄は暦月で締めるため、期間の切り替えには従わない
function laborWasteMonth(sales, dateStr) {
    const prefix = dateStr.slice(0, 8);
    return laborWasteSummary(Object.keys(sales || {}).filter(k => k.startsWith(prefix)).map(k => laborWasteAmount(sales, k)));
}

// 保存済みの売上と廃棄を入力欄へ写す。入力中の欄には触らない
function laborSyncSalesInputs() {
    if (!laborSales || laborSales.__error) return;
    document.querySelectorAll('.labor-sales-input, .labor-waste-input').forEach(input => {
        if (input === document.activeElement) return;
        const amount = input.classList.contains('labor-waste-input')
            ? laborWasteAmount(laborSales, input.dataset.date)
            : laborSalesAmount(laborSales, input.dataset.date);
        input.value = amount === null ? '' : amount;
    });
    laborRefreshSalesView();
}

// 入力欄の今の値から、各日の人件費率と集計の数字を書き直す（再描画はしない）
function laborRefreshSalesView() {
    const amountOf = input => {
        const value = input.value.trim() === '' ? NaN : Number(input.value);
        return Number.isFinite(value) && value > 0 ? value : null;
    };
    const rows = [];
    document.querySelectorAll('.labor-sales-input').forEach(input => {
        const cost = Number(input.dataset.cost) || 0;
        const sales = amountOf(input);
        rows.push({ cost, sales });
        const cell = input.closest('tr').querySelector('.labor-ratio');
        if (cell) cell.textContent = laborRatioText(cost, sales);
    });
    const sum = laborSalesSummary(rows);
    const total = document.getElementById('laborSalesTotal');
    const ratio = document.getElementById('laborRatioTotal');
    const label = document.getElementById('laborRatioLabel');
    if (total) total.textContent = sum.count ? laborYen(sum.sales) : '—';
    if (ratio) ratio.textContent = laborRatioText(sum.cost, sum.sales);
    if (label) label.textContent = `人件費率（入力済み${sum.count}日）`;

    const waste = laborWasteSummary([...document.querySelectorAll('.labor-waste-input')].map(amountOf));
    const wasteTotal = document.getElementById('laborWasteTotal');
    const wasteAvg = document.getElementById('laborWasteAvg');
    const wasteLabel = document.getElementById('laborWasteAvgLabel');
    if (wasteTotal) wasteTotal.textContent = waste.count ? laborYen(waste.total) : '—';
    if (wasteAvg) wasteAvg.textContent = waste.count ? laborYen(waste.avg) : '—';
    if (wasteLabel) wasteLabel.textContent = `廃棄 1日平均（入力済み${waste.count}日）`;
}

// 売上・廃棄の入力が確定した時に、その日のぶんだけ dailySales/{日付} に書く。
// 1日ぶんを { amount: 売上, waste: 廃棄 } でまとめて持つ。ルールが amount を数値で求めるので、廃棄だけの日は amount を 0 にする
function laborSalesChanged(input) {
    if (!isLaborCostManager() || !laborSales || laborSales.__error) return;
    const dateStr = input.dataset.date || '';
    if (!LABOR_DATE_PATTERN.test(dateStr)) return;
    const row = input.closest('tr');
    if (!row) return;
    let invalid = '';
    const read = (selector, label) => {
        const el = row.querySelector(selector);
        if (!el) return 0;
        const text = el.value.trim();
        const amount = text === '' ? 0 : Number(text);
        // 数字として読めない入力は value が空になる。空欄（＝消す）と取り違えない
        if ((el.validity && el.validity.badInput) || !Number.isFinite(amount) || amount < 0 || amount > LABOR_SALES_MAX) {
            invalid = invalid || label;
            return 0;
        }
        return Math.round(amount);
    };
    const sales = read('.labor-sales-input', '売上');
    const waste = read('.labor-waste-input', '廃棄');
    if (invalid) { showToast(`${spDateLabel(dateStr)}の${invalid}を確認してください`, 'error'); return; }
    if (sales === (laborSalesAmount(laborSales, dateStr) || 0) && waste === (laborWasteAmount(laborSales, dateStr) || 0)) return;
    const ref = database.ref('dailySales/' + dateStr);
    let job;
    if (sales > 0 || waste > 0) {
        const data = { amount: sales, updatedAt: new Date().toISOString(), updatedBy: getCurrentStaffId() || '' };
        if (waste > 0) data.waste = waste;
        job = ref.set(data);
    } else {
        job = ref.remove();
    }
    job.catch(err => {
        console.error('売上・廃棄の保存に失敗:', err);
        showToast('保存できませんでした', 'error');
    });
}

function renderLaborCostAdmin(container) {
    if (!isLaborCostManager()) {
        container.innerHTML = '<p class="labor-empty">人件費は店長・担当者のアカウントでログインした時だけ表示されます。</p>';
        return;
    }
    if (laborSales === null) startLaborSalesWatch();
    if (laborWages === null) {
        container.innerHTML = '<p class="labor-empty">読み込み中...</p>';
        loadLaborWages();
        return;
    }
    if (laborSales === null) {
        container.innerHTML = '<p class="labor-empty">読み込み中...</p>';
        return;
    }
    if (laborWages.__error) {
        container.innerHTML = '<p class="labor-empty">時給データを読み込めませんでした。データベースのルール（wages）が反映されているか確認してください。</p>'
            + '<p class="labor-empty"><button class="btn btn-secondary btn-sm" onclick="laborWages = null; renderAdminPanel()">もう一度読み込む</button></p>';
        return;
    }
    if (!laborMonth) laborMonth = laborCurrentPeriodMonth();

    const period = laborPeriodRange(laborMonth);
    const payroll = laborPeriodMode === 'payroll';
    const periodLabel = payroll
        ? `${period.start.getFullYear()}年${period.start.getMonth() + 1}月${period.start.getDate()}日〜`
            + `${period.end.getFullYear() !== period.start.getFullYear() ? period.end.getFullYear() + '年' : ''}${period.end.getMonth() + 1}月${period.end.getDate()}日`
        : `${period.start.getFullYear()}年${period.start.getMonth() + 1}月1日〜${period.end.getDate()}日`;
    const result = calcPeriodLabor(period.start, period.end, laborWages, state.employees, buildShiftIndex());
    const todayStr = formatDate(new Date());
    const workedDays = result.days.filter(d => d.entries.length > 0).length;
    // 累計は、時給の人はその日までのぶん、月給の人は満額
    const toDate = laborPersonTotals(result.days, todayStr).reduce((sum, p) => sum + p.past, 0);
    const today = result.days.find(d => d.date === todayStr);
    const isCurrentMonth = !!today;
    const now = new Date();
    const yesterdayStr = formatDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    const personTotals = laborPersonTotals(result.days, yesterdayStr);
    const toYesterday = personTotals.reduce((sum, p) => sum + p.past, 0);

    // 売上が読めない時（ルール未反映など）も人件費は見せ、売上欄だけ止める
    const salesOk = !laborSales.__error;
    const sales = salesOk ? laborSales : {};
    const salesSum = laborSalesSummary(result.days.map(d => ({ cost: d.cost, sales: laborSalesAmount(sales, d.date) })));

    // 他のデータの更新でこの画面が作り直されても、打ちかけの売上を消さない
    const active = document.activeElement;
    const typingClass = active && active.classList
        ? ['labor-sales-input', 'labor-waste-input'].find(c => active.classList.contains(c))
        : null;
    const typing = typingClass && container.contains(active)
        ? { cls: typingClass, date: active.dataset.date, value: active.value }
        : null;
    const wasteSum = laborWasteSummary(result.days.map(d => laborWasteAmount(sales, d.date)));

    const warnings = [];
    if (!salesOk) {
        warnings.push('売上データを読み込めませんでした。データベースのルール（dailySales）が反映されているか確認してください');
    }
    if (result.unregistered.length) {
        warnings.push(`時給未登録 ${result.unregistered.length}人（0円で計算）: ${result.unregistered.map(spEscape).join('、')}`);
    }

    if (result.leaveUnknown.length) {
        warnings.push(`有給の勤務時間が記録に無く計上0円: ${result.leaveUnknown.map(spEscape).join('、')}`);
    }

    let html = `
        <div class="labor-cost">
            <div class="labor-mode-switch" role="group" aria-label="集計期間の区切り方">
                <button class="btn btn-sm ${payroll ? 'btn-secondary' : 'btn-primary'}" aria-pressed="${!payroll}" onclick="laborSetPeriodMode('calendar')" title="1日〜月末で集計">売上・廃棄金額入力</button>
                <button class="btn btn-sm ${payroll ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${payroll}" onclick="laborSetPeriodMode('payroll')" title="16日〜翌月15日（給与の締め）で集計">人件費・時給入力</button>
            </div>
            <div class="labor-month-nav">
                <button class="btn btn-secondary btn-sm" onclick="laborShiftMonth(-1)">◀ 前の期間</button>
                <strong class="labor-month-label">${periodLabel}</strong>
                <button class="btn btn-secondary btn-sm" onclick="laborShiftMonth(1)">次の期間 ▶</button>
                <button class="btn btn-secondary btn-sm" onclick="laborThisMonth()">今の期間</button>
            </div>
            <p class="labor-note">${payroll ? '毎月16日〜翌月15日締め（給与の締め）で集計します。' : '毎月1日〜月末で集計します。'}月給の人は、累計と期間合計に月給を満額で入れます（日別の表では出勤日に、シフトが無い人は全日に均等に割って表示）。シフト表の予定から計算した概算です。深夜（22時〜翌5時）と1日8時間超は25%増し。夜勤は開始日に計上。有給は予定していた勤務時間ぶんの賃金を計上（労働時間には入れません）。交通費は時給設定に金額を入れた人だけ、出勤1回ごとに計上します。週40時間超の割増・社会保険料は含みません。売上と廃棄金額は税抜で入力します（入力するとすぐ保存）。人件費率は人件費÷売上で、集計の率は売上を入れた日だけで計算します。</p>
            ${warnings.map(w => `<p class="labor-warning">⚠️ ${w}</p>`).join('')}
            <div class="fixed-shift-summary labor-summary">
                ${isCurrentMonth ? `<div class="summary-item"><span class="summary-label">今日</span><span class="summary-value">${laborYen(today.cost)}</span></div>` : ''}
                <div class="summary-item"><span class="summary-label">期間合計${isCurrentMonth ? '（予定込み）' : ''}</span><span class="summary-value">${laborYen(result.totalCost)}</span></div>
                ${isCurrentMonth ? `<div class="summary-item"><span class="summary-label">昨日までの累計（月給は満額）</span><span class="summary-value">${laborYen(toYesterday)}</span></div>` : ''}
                ${isCurrentMonth ? `<div class="summary-item"><span class="summary-label">今日までの累計（月給は満額）</span><span class="summary-value">${laborYen(toDate)}</span></div>` : ''}
                <div class="summary-item"><span class="summary-label">1日平均</span><span class="summary-value">${laborYen(workedDays ? result.totalCost / workedDays : 0)}</span></div>
                <div class="summary-item"><span class="summary-label">総労働時間</span><span class="summary-value">${(result.totalWorkMin / 60).toFixed(1)}h</span></div>
                <div class="summary-item"><span class="summary-label">売上合計（税抜）</span><span class="summary-value" id="laborSalesTotal">${salesSum.count ? laborYen(salesSum.sales) : '—'}</span></div>
                <div class="summary-item"><span class="summary-label" id="laborRatioLabel">人件費率（入力済み${salesSum.count}日）</span><span class="summary-value" id="laborRatioTotal">${laborRatioText(salesSum.cost, salesSum.sales)}</span></div>
                <div class="summary-item"><span class="summary-label">廃棄合計（税抜）</span><span class="summary-value" id="laborWasteTotal">${wasteSum.count ? laborYen(wasteSum.total) : '—'}</span></div>
                <div class="summary-item"><span class="summary-label" id="laborWasteAvgLabel">廃棄 1日平均（入力済み${wasteSum.count}日）</span><span class="summary-value" id="laborWasteAvg">${wasteSum.count ? laborYen(wasteSum.avg) : '—'}</span></div>
            </div>
            <div class="labor-table-wrap">
            <table class="labor-table">
                <thead><tr><th>日付</th><th>人数</th><th>労働時間</th><th>人件費</th><th>売上（税抜）</th><th>廃棄（税抜）</th><th>人件費率</th></tr></thead>
                <tbody>
    `;

    result.days.forEach(day => {
        const open = day.date === laborOpenDate;
        const date = spParseDate(day.date);
        const dow = date.getDay();
        const rowClass = [
            'labor-day-row',
            day.date === todayStr ? 'is-today' : '',
            (dow === 0 || getJapaneseHoliday(date)) ? 'is-sunday' : (dow === 6 ? 'is-saturday' : ''),
            open ? 'is-open' : ''
        ].filter(Boolean).join(' ');
        const daySales = laborSalesAmount(sales, day.date);
        const dayWaste = laborWasteAmount(sales, day.date);
        // 明日以降はまだ売上が無いので入力させない
        const salesOff = (!salesOk || day.date > todayStr) ? 'disabled' : '';
        html += `
            <tr class="${rowClass}" onclick="laborToggleDay('${day.date}')">
                <td>${open ? '▼' : '▶'} ${spDateLabel(day.date)}</td>
                <td>${day.people}人${day.leaveCount ? `<span class="labor-tag">有給${day.leaveCount}</span>` : ''}</td>
                <td>${laborDuration(day.workMin)}</td>
                <td class="labor-amount">${laborYen(day.cost)}</td>
                <td class="labor-sales-cell" onclick="event.stopPropagation()"><input type="number" class="labor-sales-input" inputmode="numeric" min="0" step="1" data-date="${day.date}" data-cost="${Math.round(day.cost)}" value="${daySales === null ? '' : daySales}" placeholder="${salesOff ? '' : '売上'}" aria-label="${spDateLabel(day.date)}の売上（税抜）" oninput="laborRefreshSalesView()" onchange="laborSalesChanged(this)" onblur="laborSalesChanged(this)" ${salesOff}></td>
                <td class="labor-sales-cell" onclick="event.stopPropagation()"><input type="number" class="labor-waste-input" inputmode="numeric" min="0" step="1" data-date="${day.date}" value="${dayWaste === null ? '' : dayWaste}" placeholder="${salesOff ? '' : '廃棄'}" aria-label="${spDateLabel(day.date)}の廃棄金額（税抜）" oninput="laborRefreshSalesView()" onchange="laborSalesChanged(this)" onblur="laborSalesChanged(this)" ${salesOff}></td>
                <td class="labor-amount labor-ratio">${laborRatioText(day.cost, daySales)}</td>
            </tr>`;
        if (open) {
            html += `<tr class="labor-detail-row"><td colspan="7">`;
            if (day.entries.length === 0) {
                html += '<p class="labor-empty">この日の勤務はありません。</p>';
            } else {
                html += `<table class="labor-detail-table">
                    <thead><tr><th>名前</th><th>休憩</th><th>実働</th><th>うち深夜</th><th>うち残業</th><th>交通費</th><th>金額</th></tr></thead><tbody>`;
                day.entries.forEach(e => {
                    const tag = e.type === 'monthly' ? '<span class="labor-tag">月給</span>'
                        : (e.type === 'none' ? '<span class="labor-tag warn">未登録</span>' : '');
                    const leaveTag = e.leave ? '<span class="labor-tag">有給</span>' : '';
                    html += `<tr>
                        <td>${spEscape(e.name)} ${leaveTag}${tag}</td>
                        <td>${laborDuration(e.breakMin)}</td>
                        <td>${laborDuration(e.workMin)}</td>
                        <td>${laborDuration(e.nightMin)}</td>
                        <td>${laborDuration(e.overtimeMin)}</td>
                        <td>${e.transport ? laborYen(e.transport) : '—'}</td>
                        <td class="labor-amount">${laborYen(e.cost + e.transport)}</td>
                    </tr>`;
                });
                html += '</tbody></table>';
            }
            html += '</td></tr>';
        }
    });

    html += `
                </tbody>
            </table>
            </div>

            <h4 class="labor-heading">個人別の合計</h4>
            <p class="labor-note">手元の給与計算と一人ずつ見比べるための表です。出勤・実働・深夜・交通費・「昨日まで」は昨日までのぶん、「期間合計」はこの先の予定も含みます。金額は交通費込み。月給の人は「昨日まで」にも月給を満額で入れています。${result.excluded.length ? `「除外」のため入れていない人: ${result.excluded.map(spEscape).join('、')}。` : ''}</p>
            <div class="labor-table-wrap">
            <table class="labor-detail-table labor-person-table">
                <thead><tr><th>名前</th><th>出勤</th><th>実働</th><th>うち深夜</th><th>交通費</th><th>昨日まで</th><th>期間合計</th></tr></thead>
                <tbody>
                    ${personTotals.map(p => `<tr>
                        <td>${spEscape(p.name)} ${p.type === 'monthly' ? '<span class="labor-tag">月給</span>' : (p.type === 'none' ? '<span class="labor-tag warn">未登録</span>' : '')}</td>
                        <td>${p.shifts ? p.shifts + '日' : '—'}${p.leaves ? `<span class="labor-tag">有給${p.leaves}</span>` : ''}</td>
                        <td>${laborDuration(p.workMin)}</td>
                        <td>${laborDuration(p.nightMin)}</td>
                        <td>${p.transport ? laborYen(p.transport) : '—'}</td>
                        <td class="labor-amount">${laborYen(p.past)}</td>
                        <td class="labor-amount">${laborYen(p.total)}</td>
                    </tr>`).join('')}
                    ${personTotals.length === 0 ? '<tr><td colspan="7" class="labor-empty">この期間の勤務はありません。</td></tr>' : `<tr class="labor-person-total">
                        <td>合計</td><td></td>
                        <td>${laborDuration(personTotals.reduce((s, p) => s + p.workMin, 0))}</td>
                        <td>${laborDuration(personTotals.reduce((s, p) => s + p.nightMin, 0))}</td>
                        <td>${laborYen(personTotals.reduce((s, p) => s + p.transport, 0))}</td>
                        <td class="labor-amount">${laborYen(toYesterday)}</td>
                        <td class="labor-amount">${laborYen(result.totalCost)}</td>
                    </tr>`}
                </tbody>
            </table>
            </div>

            <h4 class="labor-heading">時給設定</h4>
            <p class="labor-note">交通費は出勤1回あたりの金額です（無い人は空欄）。休憩は空欄なら法定どおり（6時間超で45分、8時間を超える長さで60分）。分数を入れると、6時間を超える勤務でその値を引きます。「除外」の人は人件費に入りません。</p>
            <div class="labor-wage-list">
    `;

    const sorted = [...state.employees].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ja'));
    sorted.forEach(emp => {
        if (!LABOR_KEY_PATTERN.test(String(emp.id))) return;
        const w = laborWages[emp.id] || {};
        const type = ['hourly', 'monthly', 'excluded'].includes(w.type) ? w.type : 'hourly';
        const amount = w.amount > 0 ? w.amount : '';
        const brk = Number.isFinite(w.breakMinutes) ? w.breakMinutes : '';
        const off = type === 'excluded' ? 'disabled' : '';
        const transport = w.transport > 0 ? w.transport : '';
        html += `
            <div class="labor-wage-row" data-emp-id="${emp.id}">
                <span class="labor-wage-name">${spEscape(emp.name)}</span>
                <select class="labor-wage-type" onchange="laborWageTypeChanged(this)">
                    <option value="hourly" ${type === 'hourly' ? 'selected' : ''}>時給</option>
                    <option value="monthly" ${type === 'monthly' ? 'selected' : ''}>月給</option>
                    <option value="excluded" ${type === 'excluded' ? 'selected' : ''}>除外</option>
                </select>
                <label class="labor-wage-field"><input type="number" class="labor-wage-amount" inputmode="numeric" min="0" step="1" value="${amount}" placeholder="金額" ${off}><span>円</span></label>
                <label class="labor-wage-field"><span>休憩</span><input type="number" class="labor-wage-break" inputmode="numeric" min="0" max="480" step="5" value="${brk}" placeholder="法定" ${off}><span>分</span></label>
                <label class="labor-wage-field"><span>交通費</span><input type="number" class="labor-wage-transport" inputmode="numeric" min="0" step="1" value="${transport}" placeholder="なし" ${off}><span>円/回</span></label>
            </div>`;
    });

    html += `
            </div>
            <div class="labor-wage-actions">
                <button class="btn btn-primary" onclick="saveLaborWages()">💾 時給設定を保存</button>
            </div>
        </div>
    `;

    container.innerHTML = html;

    if (typing) {
        const input = [...container.querySelectorAll('.' + typing.cls)].find(el => el.dataset.date === typing.date);
        if (input && !input.disabled) {
            input.value = typing.value;
            input.focus();
            laborRefreshSalesView();
        }
    }
}

// ========================================
// シフト削減の下書き（店長と担当者専用）
// ----------------------------------------
// - 本番のシフト（shifts / fixedShifts / shiftOverrides）を写した「下書き」を shiftDraft に置き、
//   下書きモード中はいつものシフト表の操作がそのまま下書きだけを書き換える
// - 仕組み: 下書きモード中は state の3キーを下書きの中身に差し替え、本番の最新は shiftDraftLive に受ける。
//   saveToFirebase は shiftDraftQueueSave に回り、本番へは書かない
// - 申請の承認など、シフトと一緒に本番の別データを書き換える操作は下書き中は通さない
//   （下書きを捨てた時に「承認済みなのにシフトが変わっていない」状態になるのを防ぐ）
// - 反映は、下書きを作った時点（base）から変えたレコードだけを本番に書く。全件上書きはしない
// - 読み書きできるのは LABOR_COST_STAFF_IDS の人だけ（firebase_rules.json の shiftDraft / shiftDraftUndo）
// ========================================
const SHIFT_DRAFT_KEYS = ['shifts', 'fixedShifts', 'shiftOverrides'];
// 下書き中に本番へ書かせないキー（シフトの変更と組になって動く申請まわり）
const SHIFT_DRAFT_BLOCKED_KEYS = ['changeRequests', 'leaveRequests', 'holidayRequests', 'swapRequests', 'specialEvents'];

let shiftDraftRemote;          // undefined = 未読み込み、null = 下書きなし、{ meta, base, data } = 下書きあり
let shiftDraftUndo = null;     // 直前の反映を取り消すための記録
let shiftDraftRefs = null;     // 購読。ログアウトで外す
let shiftDraftActive = false;  // この端末が下書きを表示中か
let shiftDraftLive = null;     // 下書き表示中の、本番の最新 { キー: 配列 }
let shiftDraftBatch = null;    // 同じ操作の中で出た保存をまとめる

function shiftDraftToMap(list) {
    const map = {};
    (list || []).forEach(item => { if (item && item.id != null) map[item.id] = item; });
    return JSON.parse(JSON.stringify(map));
}

function shiftDraftList(map) {
    return map ? Object.values(JSON.parse(JSON.stringify(map))) : [];
}

// 比較用の文字列。Firebase は null・空の入れ物を保存しないので、それらを除いてキー順にそろえる
function shiftDraftStable(value) {
    const clean = v => {
        if (v === null || v === undefined) return undefined;
        if (Array.isArray(v)) {
            const arr = v.map(clean).map(x => (x === undefined ? null : x));
            return arr.length ? arr : undefined;
        }
        if (typeof v === 'object') {
            const out = {};
            Object.keys(v).sort().forEach(k => { const c = clean(v[k]); if (c !== undefined) out[k] = c; });
            return Object.keys(out).length ? out : undefined;
        }
        return v;
    };
    return JSON.stringify(clean(value)) || '';
}

function shiftDraftUsable() {
    return !!shiftDraftRemote && !shiftDraftRemote.__error;
}

// ログイン確定後に呼ぶ（店長と担当者だけ）
function startShiftDraftWatch() {
    if (shiftDraftRefs || !currentUser) return;
    const uid = currentUser.uid;
    const draftRef = database.ref('shiftDraft');
    const undoRef = database.ref('shiftDraftUndo');
    const refs = { draftRef, undoRef };
    shiftDraftRefs = refs;
    const alive = () => shiftDraftRefs === refs && currentUser && currentUser.uid === uid && isLaborCostManager();
    draftRef.on('value', snap => {
        if (!alive()) return;
        shiftDraftRemote = snap.val();
        if (shiftDraftActive) {
            if (!shiftDraftRemote) {
                shiftDraftLeave();
                showToast('下書きは閉じられました（反映または破棄）');
            } else if (!shiftDraftBatch) {
                shiftDraftLoadIntoState();
            }
        }
        scheduleRender(['main', 'adminPanel']);
    }, err => {
        console.error('下書きの読み込みに失敗:', err);
        if (shiftDraftRefs !== refs) return;
        if (shiftDraftActive) shiftDraftLeave();
        shiftDraftRemote = { __error: true };
        scheduleRender(['main']);
    });
    undoRef.on('value', snap => {
        if (!alive()) return;
        shiftDraftUndo = snap.val();
        scheduleRender(['main']);
    }, err => console.error('取り消し記録の読み込みに失敗:', err));
}

// ログアウト時の後始末
function resetShiftDraft() {
    if (shiftDraftActive) shiftDraftLeave();
    if (shiftDraftRefs) { shiftDraftRefs.draftRef.off(); shiftDraftRefs.undoRef.off(); shiftDraftRefs = null; }
    shiftDraftRemote = undefined;
    shiftDraftUndo = null;
    shiftDraftBatch = null;
    renderShiftDraftBar();
}

// 下書きの中身を画面の状態に入れる
function shiftDraftLoadIntoState() {
    if (!shiftDraftActive || !shiftDraftUsable()) return;
    const data = shiftDraftRemote.data || {};
    SHIFT_DRAFT_KEYS.forEach(key => { state[key] = shiftDraftList(data[key]); });
}

// 本番のシフトで fn を実行する（下書き表示中に、本番の人件費を計算するため）
function shiftDraftWithLive(fn) {
    if (!shiftDraftActive || !shiftDraftLive) return fn();
    const keep = {};
    SHIFT_DRAFT_KEYS.forEach(key => { keep[key] = state[key]; state[key] = shiftDraftLive[key]; });
    try { return fn(); } finally { SHIFT_DRAFT_KEYS.forEach(key => { state[key] = keep[key]; }); }
}

function shiftDraftCreate() {
    if (!state.isAdmin || !isLaborCostManager() || shiftDraftRemote === undefined) return;
    if (shiftDraftUsable()) { shiftDraftOpen(); return; }
    if (!confirm('今のシフト表を写して、下書きを作ります。\n\n下書きの中での変更は、「本番に反映」を押すまで他の人には見えません。')) return;
    const snapshot = {};
    SHIFT_DRAFT_KEYS.forEach(key => { snapshot[key] = shiftDraftToMap(state[key]); });
    const now = new Date().toISOString();
    const who = getCurrentStaffId() || '';
    database.ref('shiftDraft').set({
        meta: { createdAt: now, createdBy: who, updatedAt: now, updatedBy: who },
        base: snapshot,
        data: snapshot
    }).then(() => {
        shiftDraftOpen();
        showToast('下書きを作りました。自由に組み直してください');
    }).catch(err => {
        console.error('下書きの作成に失敗:', err);
        showToast('下書きを作れませんでした。データベースのルール（shiftDraft）が反映されているか確認してください', 'error');
    });
}

function shiftDraftOpen() {
    if (shiftDraftActive || !shiftDraftUsable() || !state.isAdmin || !isLaborCostManager()) return;
    shiftDraftLive = {};
    SHIFT_DRAFT_KEYS.forEach(key => { shiftDraftLive[key] = state[key]; });
    shiftDraftActive = true;
    shiftDraftLoadIntoState();
    scheduleRender(['main', 'adminPanel']);
}

// 下書きの表示をやめて本番の表示に戻す（下書きは残る）
function shiftDraftLeave() {
    if (!shiftDraftActive) return;
    SHIFT_DRAFT_KEYS.forEach(key => { state[key] = (shiftDraftLive && shiftDraftLive[key]) || []; });
    shiftDraftActive = false;
    shiftDraftLive = null;
    shiftDraftBatch = null;
    scheduleRender(['main', 'adminPanel']);
}

function shiftDraftDiscard() {
    if (!shiftDraftUsable() || !isLaborCostManager()) return;
    if (!confirm('下書きを捨てます。組み直した内容は消え、元に戻せません。\n（本番のシフト表は変わりません）\n\nよろしいですか？')) return;
    database.ref('shiftDraft').remove()
        .then(() => showToast('下書きを捨てました'))
        .catch(err => { console.error('下書きの破棄に失敗:', err); showToast('下書きを捨てられませんでした', 'error'); });
}

// 下書きモード中の saveToFirebase の受け皿。1回の操作で出た保存をまとめて扱う
function shiftDraftQueueSave(key, data) {
    if (!SHIFT_DRAFT_KEYS.includes(key) && !SHIFT_DRAFT_BLOCKED_KEYS.includes(key)) return null; // シフトと関係ないデータは通常どおり保存
    if (!shiftDraftBatch) {
        shiftDraftBatch = { saves: {}, blocked: [] };
        setTimeout(shiftDraftFlush, 0);
    }
    if (SHIFT_DRAFT_KEYS.includes(key)) shiftDraftBatch.saves[key] = shiftDraftToMap(data);
    else shiftDraftBatch.blocked.push(key);
    return Promise.resolve();
}

function shiftDraftFlush() {
    const batch = shiftDraftBatch;
    shiftDraftBatch = null;
    if (!batch || !shiftDraftActive || !shiftDraftUsable()) return;
    if (batch.blocked.length) {
        // 申請の承認などは下書きでは扱わない。途中まで変わった画面の状態を、保存済みの内容に戻す
        shiftDraftLoadIntoState();
        [...new Set(batch.blocked)].forEach(key => {
            database.ref(key).once('value').then(snap => {
                const value = snap.val();
                state[key] = value ? Object.values(value) : [];
                scheduleRender(['main', 'adminPanel']);
            }).catch(err => console.error(`${key} の読み直しに失敗:`, err));
        });
        showToast('下書きモード中は、申請の承認や臨時シフトの変更はできません。下書きを閉じてから操作してください', 'error');
        scheduleRender(['main', 'adminPanel']);
        return;
    }
    const updates = {};
    Object.keys(batch.saves).forEach(key => { updates['data/' + key] = batch.saves[key]; });
    updates['meta/updatedAt'] = new Date().toISOString();
    updates['meta/updatedBy'] = getCurrentStaffId() || '';
    database.ref('shiftDraft').update(updates).catch(err => {
        console.error('下書きの保存に失敗:', err);
        showToast('下書きを保存できませんでした。通信状態を確認してください', 'error');
        shiftDraftLoadIntoState();
        scheduleRender(['main', 'adminPanel']);
    });
}

// 下書きを作った時点から変えたレコードの一覧。conflict は、その間に本番側でも変わっていたもの
function shiftDraftDiff(draft, live) {
    const changes = [];
    SHIFT_DRAFT_KEYS.forEach(key => {
        const base = (draft.base && draft.base[key]) || {};
        const data = (draft.data && draft.data[key]) || {};
        const now = live[key] || {};
        new Set([...Object.keys(base), ...Object.keys(data)]).forEach(id => {
            const b = base[id], d = data[id], l = now[id];
            if (shiftDraftStable(b) === shiftDraftStable(d)) return;
            changes.push({
                key, id,
                type: !b ? 'add' : (!d ? 'remove' : 'change'),
                value: d || null,
                previous: l || null,
                conflict: shiftDraftStable(b) !== shiftDraftStable(l),
                name: (d || b || {}).name || ''
            });
        });
    });
    return changes;
}

function shiftDraftApply() {
    if (!shiftDraftActive || !shiftDraftUsable() || !isLaborCostManager()) return;
    if (shiftDraftBatch) { showToast('保存中です。少し待ってからもう一度押してください'); return; }
    const live = {};
    SHIFT_DRAFT_KEYS.forEach(key => { live[key] = shiftDraftToMap(shiftDraftLive[key]); });
    const changes = shiftDraftDiff(shiftDraftRemote, live);
    if (changes.length === 0) { showToast('下書きに変更がありません'); return; }
    const count = type => changes.filter(c => c.type === type).length;
    const conflicts = changes.filter(c => c.conflict);
    let message = `下書きを本番のシフト表に反映します。\n\n追加 ${count('add')}件 / 変更 ${count('change')}件 / 削除 ${count('remove')}件\n\n反映すると、全員のシフト表がすぐに変わります。`;
    if (conflicts.length) {
        const names = [...new Set(conflicts.map(c => c.name).filter(Boolean))].slice(0, 8).join('、');
        message += `\n\n⚠️ 下書きを作ったあとに、本番側でも変わったシフトが ${conflicts.length}件あります${names ? `（${names}）` : ''}。\n反映すると、そのシフトは下書きの内容で上書きされます。`;
    }
    message += '\n\nよろしいですか？';
    if (!confirm(message)) return;

    const updates = {};
    const undoItems = [];
    changes.forEach(c => {
        updates[`${c.key}/${c.id}`] = c.value;
        undoItems.push(c.previous ? { key: c.key, id: c.id, previous: c.previous } : { key: c.key, id: c.id });
    });
    updates.shiftDraft = null;
    updates.shiftDraftUndo = { appliedAt: new Date().toISOString(), appliedBy: getCurrentStaffId() || '', items: undoItems };
    database.ref().update(updates)
        .then(() => showToast(`本番に反映しました（${changes.length}件）`))
        .catch(err => {
            console.error('下書きの反映に失敗:', err);
            showToast('反映できませんでした。本番のシフト表は変わっていません', 'error');
        });
}

// 直前の反映を取り消す。反映で書き換えたレコードを、反映前の内容に戻す
function shiftDraftUndoApply() {
    if (!shiftDraftUndo || !Array.isArray(shiftDraftUndo.items) || !isLaborCostManager() || shiftDraftActive) return;
    if (!confirm(`直前の反映（${shiftDraftUndo.items.length}件）を取り消して、反映前のシフトに戻します。\n\n反映のあとに同じシフトを変更していた場合、その変更も消えます。\n\nよろしいですか？`)) return;
    const updates = {};
    shiftDraftUndo.items.forEach(item => {
        if (!SHIFT_DRAFT_KEYS.includes(item.key) || item.id == null) return;
        updates[`${item.key}/${item.id}`] = item.previous || null;
    });
    updates.shiftDraftUndo = null;
    database.ref().update(updates)
        .then(() => showToast('反映を取り消しました'))
        .catch(err => { console.error('取り消しに失敗:', err); showToast('取り消せませんでした', 'error'); });
}

// 下書き表示中の、その日の本番の人件費（差額を出すため）。出せない時は null
function shiftDraftLiveCost(dateStr, cache) {
    if (!shiftDraftActive) return null;
    return shiftDraftWithLive(() => {
        if (!cache.index) cache.index = buildShiftIndex();
        const day = laborGanttDay(dateStr, cache.index, cache.days);
        return day ? day.cost : null;
    });
}

function shiftDraftTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// シフト表の上に出す帯。店長と担当者が管理者モードの時だけ
function renderShiftDraftBar() {
    let bar = document.getElementById('shiftDraftBar');
    const show = typeof state !== 'undefined' && state.isAdmin && isLaborCostManager() && shiftDraftRemote !== undefined && !(shiftDraftRemote && shiftDraftRemote.__error);
    document.body.classList.toggle('shift-draft-mode', !!(show && shiftDraftActive));
    if (!show) { if (bar) bar.remove(); return; }
    if (!bar) {
        const anchor = document.querySelector('.gantt-container');
        if (!anchor || !anchor.parentNode) return;
        bar = document.createElement('div');
        bar.id = 'shiftDraftBar';
        anchor.parentNode.insertBefore(bar, anchor);
    }
    bar.className = 'shift-draft-bar' + (shiftDraftActive ? ' is-active' : '');

    if (!shiftDraftRemote) {
        const undo = shiftDraftUndo && Array.isArray(shiftDraftUndo.items)
            ? `<button class="btn btn-secondary btn-sm" onclick="shiftDraftUndoApply()">↩ ${shiftDraftTime(shiftDraftUndo.appliedAt)} の反映を取り消す</button>` : '';
        bar.innerHTML = `<span class="shift-draft-title">✂️ シフト削減の下書き</span>
            <span class="shift-draft-actions"><button class="btn btn-secondary btn-sm" onclick="shiftDraftCreate()">下書きを作る</button>${undo}</span>`;
        return;
    }
    const meta = shiftDraftRemote.meta || {};
    if (!shiftDraftActive) {
        bar.innerHTML = `<span class="shift-draft-title">📝 下書きがあります</span>
            <span class="shift-draft-note">最終更新 ${shiftDraftTime(meta.updatedAt)}（${spEscape(meta.updatedBy || '')}）</span>
            <span class="shift-draft-actions">
                <button class="btn btn-primary btn-sm" onclick="shiftDraftOpen()">下書きを開く</button>
                <button class="btn btn-secondary btn-sm" onclick="shiftDraftDiscard()">捨てる</button>
            </span>`;
        return;
    }

    // 表示中の週が入る期間で、本番と下書きの人件費を比べる
    let costHtml = '';
    try {
        if (laborWages && !laborWages.__error) {
            const d = new Date(state.currentWeekStart);
            const back = (laborPeriodMode === 'payroll' && d.getDate() < LABOR_PERIOD_START_DAY) ? 1 : 0;
            const first = new Date(d.getFullYear(), d.getMonth() - back, 1);
            const range = laborPeriodRange({ year: first.getFullYear(), month: first.getMonth() });
            const total = () => calcPeriodLabor(range.start, range.end, laborWages, state.employees, buildShiftIndex()).totalCost;
            const draftCost = total();
            const liveCost = shiftDraftWithLive(total);
            const diff = draftCost - liveCost;
            const label = `${range.start.getMonth() + 1}/${range.start.getDate()}〜${range.end.getMonth() + 1}/${range.end.getDate()}`;
            costHtml = `<span class="shift-draft-cost">${label}の人件費: 今 ${laborYen(liveCost)} → 下書き <strong>${laborYen(draftCost)}</strong>
                <span class="shift-draft-diff ${diff < 0 ? 'down' : (diff > 0 ? 'up' : '')}">${diff === 0 ? '差なし' : (diff < 0 ? '▼' : '▲') + laborYen(Math.abs(diff))}</span></span>`;
        }
    } catch (err) {
        console.error('下書きの人件費比較に失敗:', err);
    }
    bar.innerHTML = `<span class="shift-draft-title">📝 下書きモード</span>
        <span class="shift-draft-note">ここでの変更は、まだ本番に反映されていません</span>
        ${costHtml}
        <span class="shift-draft-actions">
            <button class="btn btn-primary btn-sm" onclick="shiftDraftApply()">本番に反映</button>
            <button class="btn btn-secondary btn-sm" onclick="shiftDraftLeave()">下書きを閉じる</button>
            <button class="btn btn-secondary btn-sm" onclick="shiftDraftDiscard()">下書きを捨てる</button>
        </span>`;
}

function laborWageTypeChanged(select) {
    const row = select.closest('.labor-wage-row');
    if (!row) return;
    const off = select.value === 'excluded';
    row.querySelectorAll('input').forEach(input => { input.disabled = off; });
}

// 画面の入力を読み、変わった人のぶんだけ wages/{id} に書く（全件上書きはしない）
function saveLaborWages() {
    if (!isLaborCostManager() || !laborWages || laborWages.__error) return;
    const updates = {};
    const next = {};
    let invalid = '';
    document.querySelectorAll('.labor-wage-row').forEach(row => {
        const id = row.dataset.empId;
        if (!LABOR_KEY_PATTERN.test(id || '')) return;
        const name = row.querySelector('.labor-wage-name').textContent;
        const type = row.querySelector('.labor-wage-type').value;
        const amountText = row.querySelector('.labor-wage-amount').value.trim();
        const breakText = row.querySelector('.labor-wage-break').value.trim();
        const amount = amountText === '' ? 0 : Number(amountText);
        const breakMinutes = breakText === '' ? null : Number(breakText);
        if (!Number.isFinite(amount) || amount < 0 || amount > 100000000) { invalid = invalid || `${name}さんの金額`; return; }
        if (breakMinutes !== null && (!Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 480)) { invalid = invalid || `${name}さんの休憩`; return; }
        const transportText = row.querySelector('.labor-wage-transport').value.trim();
        const transport = transportText === '' ? 0 : Number(transportText);
        if (!Number.isFinite(transport) || transport < 0 || transport > 100000) { invalid = invalid || `${name}さんの交通費`; return; }
        const old = laborWages[id] || {};
        const oldType = ['hourly', 'monthly', 'excluded'].includes(old.type) ? old.type : 'hourly';
        const oldBreak = Number.isFinite(old.breakMinutes) ? old.breakMinutes : null;
        const oldTransport = old.transport > 0 ? old.transport : 0;
        const data = type === 'excluded'
            // 除外にした人は、戻した時のために以前の金額・休憩・交通費を残す
            ? { type, amount: old.amount > 0 ? old.amount : 0, breakMinutes: oldBreak, transport: oldTransport }
            : { type, amount: Math.round(amount), breakMinutes, transport: Math.round(transport) };
        if (data.type === oldType && data.amount === (old.amount > 0 ? old.amount : 0) && data.breakMinutes === oldBreak && data.transport === oldTransport) return;
        data.updatedAt = new Date().toISOString();
        updates[id] = data;
        next[id] = data;
    });
    if (invalid) { showToast(`${invalid}を確認してください`, 'error'); return; }
    if (Object.keys(updates).length === 0) { showToast('変更はありません'); return; }
    database.ref('wages').update(updates)
        .then(() => {
            if (!laborWages || laborWages.__error) return;
            Object.assign(laborWages, next);
            showToast('時給設定を保存しました');
            laborRefreshGantt();
            if (state.activeAdminTab === 'laborCost') renderAdminPanel();
        })
        .catch(err => {
            console.error('時給設定の保存に失敗:', err);
            showToast('保存できませんでした', 'error');
        });
}

// ========================================
// 予約情報（予約商品・お知らせ ／ お客様のご予約）
// 見られるのは RESERVATION_VIEWER_STAFF_IDS の3名だけ、書けるのは RESERVATION_EDITOR_STAFF_IDS の2名だけ。
// - 画面で隠すだけでなく、firebase_rules.json の reservation* 3キーでも同じ番号で守っている。
//   お客様の予約票（氏名・電話番号が写る）の写真を扱うので、対象外の人の端末にはデータを一切読み込まない
//   （dataRefKeys には入れない。対象者と確かめてから once で読む）
// - reservationItems  : 予約商品・お知らせ（商品名、予約締切日、受渡日、重要度、メモ）
// - reservationOrders : お客様のご予約（商品、受渡日、受付日、数量、メモ、受渡済み、photos{pid:{thumb,order}}＝一覧用の小さな画像）
// - reservationPhotos : 予約票の写真の本体（{ご予約id}/{pid}）。1件に複数枚。開いたご予約の分だけ読む
// - ご予約のメモは1行ごとにレ点欄になる。保存時に steps{sid:{text,date,done,order}} へ写し、済んだらレ点を付ける
//   行の頭に「12日」「12/28」のような日付があれば、その日をカレンダーの「作業」の印に使う
// - 氏名や連絡先は文字では持たない。写真で確認する
// - 保存は1件ずつの個別書き込み。saveToFirebase（全件上書き）は使わない
// - 対象の3名には、ログインのたびに受渡前のご予約と期限内の予約商品をポップアップで出す
// - 一覧画面はカレンダーから始まる。受渡日と予約締切日がひと目で分かるようにするため
// ========================================
const RSV_ITEM_ID_PATTERN = /^ri-[a-z0-9]+$/;
const RSV_ORDER_ID_PATTERN = /^ro-[a-z0-9]+$/;
const RSV_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const RSV_SOON_DAYS = 3;          // 受渡が近いとして色を付ける範囲（日）
const RSV_LOGIN_MAX_ORDERS = 20;  // ログイン時に並べるご予約の上限（超えた分は件数だけ伝える）
const RSV_PHOTO_MAX_EDGE = 1600;  // 予約票の文字が拡大して読める大きさ
const RSV_THUMB_EDGE = 160;       // 一覧用の小さな画像
const RSV_MAX_PHOTOS = 6;         // ご予約1件に入れられる写真の枚数
const RSV_PID_PATTERN = /^p[a-z0-9]+$/;
const RSV_SID_PATTERN = /^s[a-z0-9]+$/;
const RSV_MAX_STEPS = 20;         // レ点欄にするメモの行数の上限

let rsvItems = [];
let rsvOrders = [];
let rsvSub = 'calendar';          // 一覧画面の切替: calendar / orders / items
let rsvCalMonth = null;           // カレンダーで開いている月（その月の1日）。null なら今月
let rsvCalDay = '';               // カレンダーで選んでいる日（YYYY-MM-DD）。空なら今日
let rsvShowDone = false;
let rsvPanel = null;              // 開いている一覧画面（無ければ null）

function isReservationViewer() {
    return RESERVATION_VIEWER_STAFF_IDS.includes(getCurrentStaffId() || '');
}

function isReservationEditor() {
    return RESERVATION_EDITOR_STAFF_IDS.includes(getCurrentStaffId() || '');
}

// ログイン確定後に呼ぶ。対象の3名にだけヘッダーの「予約情報」ボタンを出す
function applyReservationAccess() {
    const btn = document.getElementById('reservationBtn');
    if (btn) btn.style.display = isReservationViewer() ? '' : 'none';
}

// ログアウト時の後始末。次にログインした人へ前の人のデータや開いた画面を残さない
function resetReservations() {
    const btn = document.getElementById('reservationBtn');
    if (btn) btn.style.display = 'none';
    document.querySelectorAll('.rsv-overlay').forEach(el => el.remove());
    rsvItems = [];
    rsvOrders = [];
    rsvSub = 'calendar';
    rsvCalMonth = null;
    rsvCalDay = '';
    rsvShowDone = false;
    rsvPanel = null;
}

function rsvNewId(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function rsvEditorName() {
    return (currentUserData && (currentUserData.displayName || currentUserData.staffId)) || '';
}

// 今日から何日後か（過ぎていれば負）。日付として読めなければ null
function rsvDaysLeft(str) {
    const d = spParseDate(str);
    if (!d) return null;
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return Math.round((d - t) / 86400000);
}

// 対象者の時だけ読む。読めたら true
function rsvLoad() {
    if (!currentUser || !isReservationViewer()) return Promise.resolve(false);
    const uid = currentUser.uid;
    return Promise.all([
        database.ref('reservationItems').once('value'),
        database.ref('reservationOrders').once('value')
    ]).then(([itemSnap, orderSnap]) => {
        // 読み込み中にログアウト・別ユーザーへ切り替わっていたら反映しない
        if (!currentUser || currentUser.uid !== uid) return false;
        rsvItems = Object.values(itemSnap.val() || {})
            .filter(it => it && RSV_ITEM_ID_PATTERN.test(it.id || '') && typeof it.title === 'string');
        rsvOrders = Object.values(orderSnap.val() || {})
            .filter(o => o && RSV_ORDER_ID_PATTERN.test(o.id || '') && typeof o.product === 'string' && RSV_DATE_PATTERN.test(o.pickup || ''));
        return true;
    });
}

// 重要 → 締切の近い順（締切なしは後ろ）
function rsvSortedItems(list) {
    return list.slice().sort((a, b) => {
        if ((a.priority === 'high') !== (b.priority === 'high')) return a.priority === 'high' ? -1 : 1;
        if (!a.deadline || !b.deadline) return a.deadline ? -1 : (b.deadline ? 1 : 0);
        return a.deadline.localeCompare(b.deadline);
    });
}

// 受渡日（無ければ締切日）を過ぎた商品・お知らせはログイン時に出さない
function rsvActiveItems(list) {
    return list.filter(it => {
        const left = rsvDaysLeft(it.pickup || it.deadline);
        return left === null || left >= 0;
    });
}

// 受渡前 → 受渡日の早い順
function rsvSortedOrders(list) {
    return list.slice().sort((a, b) => {
        if (!!a.done !== !!b.done) return a.done ? 1 : -1;
        return a.pickup.localeCompare(b.pickup);
    });
}

// ログイン時に出すご予約: 受渡前のものすべて（受渡日を過ぎたのに未受渡のものも含む）。受渡日の早い順
function rsvOpenOrders() {
    return rsvSortedOrders(rsvOrders.filter(o => !o.done));
}

function rsvIso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function rsvDeadlineHtml(str) {
    const n = rsvDaysLeft(str);
    if (n === null) return '';
    if (n < 0) return '<span class="rsv-left rsv-left-far">締切済み</span>';
    if (n === 0) return '<span class="rsv-left rsv-left-soon">今日まで</span>';
    return `<span class="rsv-left ${n <= 3 ? 'rsv-left-soon' : n <= 7 ? 'rsv-left-near' : 'rsv-left-far'}">あと${n}日</span>`;
}

function rsvPickupHtml(o) {
    if (o.done) return '';
    const n = rsvDaysLeft(o.pickup);
    if (n < 0) return '<span class="rsv-left rsv-left-soon">受渡日を過ぎています</span>';
    if (n === 0) return '<span class="rsv-left rsv-left-soon">今日</span>';
    if (n === 1) return '<span class="rsv-left rsv-left-near">明日</span>';
    return `<span class="rsv-left ${n <= RSV_SOON_DAYS ? 'rsv-left-near' : 'rsv-left-far'}">あと${n}日</span>`;
}

// manage: 一覧画面用（更新者と、編集できる人には操作ボタンを出す）
function rsvItemCardHtml(it, manage) {
    const dates = [];
    if (spParseDate(it.deadline)) dates.push(`<span>予約締切 <b>${spDateLabel(it.deadline)}</b>${rsvDeadlineHtml(it.deadline)}</span>`);
    if (spParseDate(it.pickup)) dates.push(`<span>受渡 <b>${spDateLabel(it.pickup)}</b></span>`);
    const actions = manage && isReservationEditor()
        ? `<div class="rsv-actions">
               <button type="button" class="btn btn-secondary btn-sm" data-rsv="item-edit" data-id="${it.id}">編集</button>
               <button type="button" class="btn btn-danger btn-sm" data-rsv="item-del" data-id="${it.id}">削除</button>
           </div>` : '';
    return `<div class="rsv-card${it.priority === 'high' ? ' is-high' : ''}">
        <div class="rsv-top"><div class="rsv-title">${spEscape(it.title)}</div>${it.priority === 'high' ? '<span class="rsv-badge rsv-badge-high">重要</span>' : ''}</div>
        ${dates.length ? `<div class="rsv-dates">${dates.join('')}</div>` : ''}
        ${it.memo ? `<div class="rsv-memo">${spEscape(it.memo)}</div>` : ''}
        ${manage && it.updatedBy ? `<div class="rsv-meta">最終更新: ${spEscape(it.updatedBy)}</div>` : ''}
        ${actions}
    </div>`;
}

// ご予約の写真を並び順どおりの配列にする（壊れた項目は除く）
function rsvPhotoList(o) {
    return Object.entries((o && o.photos) || {})
        .filter(([pid, p]) => RSV_PID_PATTERN.test(pid) && p && spSafeImage(p.thumb))
        .sort((a, b) => (Number(a[1].order) || 0) - (Number(b[1].order) || 0))
        .map(([pid, p]) => ({ pid, thumb: p.thumb }));
}

// 一覧の小さな画像。1枚目を出し、複数あれば枚数を添える。押すと大きく見られる
function rsvThumbHtml(o) {
    const photos = rsvPhotoList(o);
    if (photos.length === 0) return `<div class="rsv-thumb" data-id="${o.id}">写真<br>なし</div>`;
    return `<button type="button" class="rsv-thumb" data-rsv="photo" data-id="${o.id}" aria-label="予約票の写真を大きく見る（${photos.length}枚）"><img src="${photos[0].thumb}" alt="">${photos.length > 1 ? `<span class="rsv-thumb-count">${photos.length}枚</span>` : ''}</button>`;
}

// メモを、レ点欄にする行の配列にする（空行は除く）
function rsvMemoLines(memo) {
    return String(memo || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, RSV_MAX_STEPS);
}

// 行の頭の日付を読む。「12/28」「12月28日」は月日、「12日」は日だけ。基準日（受付日）以降で最初に来るその日にする。
// 行の途中の数字（「5号」「17時」など）は日付として読まない。読めなければ空文字
function rsvLineDate(line, baseIso) {
    const base = spParseDate(baseIso) || new Date();
    base.setHours(0, 0, 0, 0);
    const text = String(line).replace(/[０-９／]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    let m = /^(\d{1,2})[\/月](\d{1,2})日?/.exec(text);
    let d = null;
    if (m) {
        d = new Date(base.getFullYear(), Number(m[1]) - 1, Number(m[2]));
        if (d.getMonth() !== Number(m[1]) - 1) return '';
        if (d < base) d = new Date(base.getFullYear() + 1, Number(m[1]) - 1, Number(m[2]));
    } else if ((m = /^(\d{1,2})日/.exec(text))) {
        const dayNum = Number(m[1]);
        d = new Date(base.getFullYear(), base.getMonth(), dayNum);
        if (d.getDate() !== dayNum || d < base) d = new Date(base.getFullYear(), base.getMonth() + 1, dayNum);
        if (d.getDate() !== dayNum) return '';
    }
    return d ? rsvIso(d) : '';
}

function rsvOrderBaseDate(o) {
    return (o && spParseDate(o.received) && o.received) || String((o && o.createdAt) || '').slice(0, 10);
}

// メモから保存用の steps を作る。前からある行（同じ文）のレ点は引き継ぐ
function rsvBuildSteps(memo, existing, baseIso) {
    const old = existing ? rsvStepList(existing) : [];
    const steps = {};
    rsvMemoLines(memo).forEach((text, i) => {
        const hit = old.findIndex(st => st.text === text);
        const prev = hit >= 0 ? old.splice(hit, 1)[0] : null;
        // 保存前の仮の番号（sm0 など）は使い回さない
        const sid = prev && !/^sm\d+$/.test(prev.sid) ? prev.sid : rsvNewId('s');
        steps[sid] = { text, date: rsvLineDate(text, baseIso), done: !!(prev && prev.done), order: i };
    });
    return steps;
}

// ご予約の進捗（メモの各行）を並び順どおりの配列にする（壊れた項目は除く）。
// steps がまだ無い古い記録は、メモの行から仮の番号（sm0, sm1…）で作る。レ点を付けた時に steps として保存される
function rsvStepList(o) {
    const stored = Object.entries((o && o.steps) || {})
        .filter(([sid, st]) => RSV_SID_PATTERN.test(sid) && st && typeof st.text === 'string' && st.text)
        .sort((a, b) => (Number(a[1].order) || 0) - (Number(b[1].order) || 0))
        .map(([sid, st]) => ({ sid, text: st.text, date: spParseDate(st.date) ? st.date : '', done: st.done === true }));
    if (stored.length || !o) return stored;
    const base = rsvOrderBaseDate(o);
    return rsvMemoLines(o.memo).map((text, i) => ({ sid: 'sm' + i, text, date: rsvLineDate(text, base), done: false }));
}

function rsvProgressText(steps) {
    const done = steps.filter(st => st.done).length;
    return `進捗 ${done} / ${steps.length}${done === steps.length ? '　すべて完了' : ''}`;
}

function rsvStepRowClass(st) {
    const left = st.date ? rsvDaysLeft(st.date) : null;
    return 'rsv-step' + (st.done ? ' is-done' : (left !== null && left < 0 ? ' is-late' : (left === 0 ? ' is-today' : '')));
}

// 進捗の一覧。レ点を付け外しできるのは書ける2名だけ（見るだけの人には押せない形で出す）
function rsvStepsHtml(o) {
    const steps = rsvStepList(o);
    if (steps.length === 0) return '';
    const canEdit = isReservationEditor();
    return `<div class="rsv-steps">
        <div class="rsv-progress" data-id="${o.id}">${rsvProgressText(steps)}</div>
        ${steps.map(st => `<label class="${rsvStepRowClass(st)}">
            <input type="checkbox" data-rsv="step-toggle" data-id="${o.id}" data-sid="${st.sid}"${st.done ? ' checked' : ''}${canEdit ? '' : ' disabled'}>
            <span class="rsv-step-text">${spEscape(st.text)}${!st.done && st.date && rsvDaysLeft(st.date) < 0 ? ' <b>（日付を過ぎています）</b>' : ''}</span>
        </label>`).join('')}
    </div>`;
}

function rsvOrderCardHtml(o, manage) {
    const overdue = !o.done && rsvDaysLeft(o.pickup) < 0;
    const photo = rsvThumbHtml(o);
    const actions = manage && isReservationEditor()
        ? `<div class="rsv-actions">
               <button type="button" class="btn ${o.done ? 'btn-secondary' : 'btn-success'} btn-sm" data-rsv="order-done" data-id="${o.id}">${o.done ? '受渡前に戻す' : '受渡済みにする'}</button>
               <button type="button" class="btn btn-secondary btn-sm" data-rsv="order-edit" data-id="${o.id}">編集</button>
               <button type="button" class="btn btn-danger btn-sm" data-rsv="order-del" data-id="${o.id}">削除</button>
           </div>` : '';
    return `<div class="rsv-card${overdue ? ' is-high' : ''}${o.done ? ' is-done' : ''}"><div class="rsv-order-row">
        ${photo}
        <div class="rsv-order-body">
            <div class="rsv-top"><div class="rsv-title">${spEscape(o.product)} × ${Number(o.qty) || 1}</div>${o.done ? '<span class="rsv-badge rsv-badge-done">受渡済み</span>' : ''}</div>
            <div class="rsv-dates"><span>受渡 <b>${spDateLabel(o.pickup)}</b>${rsvPickupHtml(o)}</span>${spParseDate(o.received) ? `<span>受付 <b>${spDateLabel(o.received)}</b></span>` : ''}</div>
            ${rsvStepsHtml(o)}
            ${manage && o.updatedBy ? `<div class="rsv-meta">登録: ${spEscape(o.updatedBy)}</div>` : ''}
            ${actions}
        </div>
    </div></div>`;
}

// 予約情報の画面はすべてここで作る。入力途中の内容を誤タップで失わないよう、背景タップでは閉じない
function rsvOpenOverlay(innerHtml) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay rsv-overlay active';
    overlay.innerHTML = innerHtml;
    overlay.addEventListener('click', rsvHandleClick);
    document.body.appendChild(overlay);
    return overlay;
}

function rsvCloseOverlay(overlay) {
    if (!overlay) return;
    if (overlay === rsvPanel) rsvPanel = null;
    overlay.remove();
}

// 予約情報の画面の中のボタンは data-rsv で振り分ける
function rsvHandleClick(e) {
    const el = e.target.closest('[data-rsv]');
    if (!el || !isReservationViewer()) return;
    const overlay = e.currentTarget;
    const id = el.dataset.id || '';
    const act = el.dataset.rsv;
    if (act === 'close') return rsvCloseOverlay(overlay);
    if (act === 'photo') return rsvOpenPhoto(id);
    if (act === 'sub') { rsvSub = ['calendar', 'orders', 'items'].includes(el.dataset.sub) ? el.dataset.sub : 'calendar'; return rsvRenderPanel(); }
    if (act === 'cal-day') { if (RSV_DATE_PATTERN.test(id)) rsvCalDay = id; return rsvRenderPanel(); }
    if (act === 'cal-nav') return rsvCalNav(Number(id) || 0);
    if (act === 'open-panel') { rsvCloseOverlay(overlay); return openReservationPanel(); }
    if (!isReservationEditor()) return;
    if (act === 'item-add') return rsvOpenItemForm(null);
    if (act === 'item-edit') return rsvOpenItemForm(id);
    if (act === 'item-del') return rsvDeleteItem(id);
    if (act === 'order-add') return rsvOpenOrderForm(null);
    if (act === 'order-edit') return rsvOpenOrderForm(id);
    if (act === 'order-del') return rsvDeleteOrder(id);
    if (act === 'order-done') return rsvToggleDone(id);
    if (act === 'photo-del') return rsvDeletePhoto(id, el.dataset.pid || '', overlay);
    if (act === 'photo-clear') return rsvClearFormPhoto(overlay, id);
    if (act === 'step-toggle') return rsvToggleStep(id, el.dataset.sid || '', el);
}

// ログイン直後: 対象の3名にだけ、受渡前のご予約と期限内の予約商品を出す。0件なら何もしない
function showLoginReservationInfo() {
    if (!isReservationViewer()) return;
    rsvLoad().then(ok => {
        if (!ok) return;
        const open = rsvOpenOrders();
        const items = rsvSortedItems(rsvActiveItems(rsvItems));
        if (open.length === 0 && items.length === 0) return;
        const sections = [];
        if (open.length) {
            const shown = open.slice(0, RSV_LOGIN_MAX_ORDERS);
            const rest = open.length - shown.length;
            sections.push(`<div class="rsv-section-head">お客様のご予約 ／ 受渡前 ${open.length}件（受渡日の早い順）</div>
                <div class="rsv-list">${shown.map(o => rsvOrderCardHtml(o, false)).join('')}</div>
                ${rest > 0 ? `<p class="rsv-sub-note rsv-more">ほか${rest}件は「カレンダーで見る」から確認できます。</p>` : ''}`);
        }
        if (items.length) sections.push(`<div class="rsv-section-head">予約商品・お知らせ</div><div class="rsv-list">${items.map(it => rsvItemCardHtml(it, false)).join('')}</div>`);
        rsvOpenOverlay(`<div class="modal rsv-modal" role="dialog" aria-modal="true" aria-label="予約関連のお知らせ">
            <div class="modal-header"><h2 class="modal-title">📌 予約関連のお知らせ</h2><button type="button" class="modal-close" data-rsv="close" aria-label="閉じる">×</button></div>
            <div class="modal-body">
                ${sections.join('')}
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary rsv-push-left" data-rsv="open-panel">📅 カレンダーで見る</button>
                    <button type="button" class="btn btn-primary" data-rsv="close">確認しました</button>
                </div>
            </div>
        </div>`);
    }).catch(err => console.error('予約情報の取得に失敗:', err));
}

// ヘッダーの「予約情報」ボタン: 一覧画面を開く（開くたびに読み直す）
function openReservationPanel() {
    if (!isReservationViewer() || rsvPanel) return;
    rsvPanel = rsvOpenOverlay(`<div class="modal modal-lg rsv-modal" role="dialog" aria-modal="true" aria-label="予約情報">
        <div class="modal-header"><h2 class="modal-title">📌 予約情報</h2><button type="button" class="modal-close" data-rsv="close" aria-label="閉じる">×</button></div>
        <div class="modal-body rsv-panel-body"><div class="rsv-empty">読み込み中…</div></div>
    </div>`);
    rsvPanel.addEventListener('change', e => {
        if (e.target.matches('[data-rsv-toggle="done"]')) { rsvShowDone = e.target.checked; rsvRenderPanel(); }
    });
    rsvLoad().then(ok => {
        if (ok) rsvRenderPanel();
        else resetReservations();
    }).catch(err => {
        console.error('予約情報の取得に失敗:', err);
        const body = rsvPanel && rsvPanel.querySelector('.rsv-panel-body');
        if (body) body.innerHTML = '<div class="rsv-empty">読み込めませんでした。通信状況を確認して、開き直してください。</div>';
    });
}

function rsvRenderPanel() {
    const body = rsvPanel && rsvPanel.querySelector('.rsv-panel-body');
    if (!body) return;
    const canEdit = isReservationEditor();
    const openCount = rsvOrders.filter(o => !o.done).length;
    let html = `<div class="rsv-tabs" role="tablist">
        <button type="button" role="tab" data-rsv="sub" data-sub="calendar" aria-selected="${rsvSub === 'calendar'}">📅 カレンダー</button>
        <button type="button" role="tab" data-rsv="sub" data-sub="orders" aria-selected="${rsvSub === 'orders'}">お客様のご予約<span class="rsv-count">${openCount}</span></button>
        <button type="button" role="tab" data-rsv="sub" data-sub="items" aria-selected="${rsvSub === 'items'}">予約商品・お知らせ<span class="rsv-count">${rsvItems.length}</span></button>
    </div>`;
    if (!canEdit) html += '<p class="rsv-sub-note">閲覧のみです。追加・修正は篠原か橋本に依頼してください。</p>';
    if (rsvSub === 'calendar') {
        html += rsvCalendarHtml();
    } else if (rsvSub === 'orders') {
        const list = rsvSortedOrders(rsvOrders.filter(o => rsvShowDone || !o.done));
        html += `<div class="rsv-list-head">
            <label class="rsv-check"><input type="checkbox" data-rsv-toggle="done"${rsvShowDone ? ' checked' : ''}> 受渡済みも表示する</label>
            ${canEdit ? '<button type="button" class="btn btn-primary" data-rsv="order-add">＋ ご予約を追加</button>' : ''}
        </div>`;
        html += list.length
            ? `<div class="rsv-list">${list.map(o => rsvOrderCardHtml(o, true)).join('')}</div>`
            : `<div class="rsv-empty">${rsvOrders.length ? '受渡前のご予約はありません。' : 'まだ登録がありません。'}</div>`;
    } else {
        const list = rsvSortedItems(rsvItems);
        html += `<div class="rsv-list-head"><span></span>${canEdit ? '<button type="button" class="btn btn-primary" data-rsv="item-add">＋ 追加</button>' : ''}</div>`;
        html += list.length
            ? `<div class="rsv-list">${list.map(it => rsvItemCardHtml(it, true)).join('')}</div>`
            : '<div class="rsv-empty">まだ登録がありません。</div>';
    }
    body.innerHTML = html;
}

// ---- カレンダー ----
// 月の表に、その日が受渡日のご予約の件数と、予約商品の締切・受渡の印を出す。日を押すと下にその日の中身が並ぶ
function rsvCalNav(step) {
    const today = new Date();
    if (step === 0) {
        rsvCalMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        rsvCalDay = rsvIso(today);
    } else {
        const base = rsvCalMonth || new Date(today.getFullYear(), today.getMonth(), 1);
        rsvCalMonth = new Date(base.getFullYear(), base.getMonth() + (step > 0 ? 1 : -1), 1);
    }
    rsvRenderPanel();
}

function rsvCalendarHtml() {
    const canEdit = isReservationEditor();
    const todayIso = rsvIso(new Date());
    if (!rsvCalMonth) { const t = new Date(); rsvCalMonth = new Date(t.getFullYear(), t.getMonth(), 1); }
    if (!rsvCalDay) rsvCalDay = todayIso;
    const year = rsvCalMonth.getFullYear();
    const month = rsvCalMonth.getMonth();
    // 日付ごとにまとめる
    const byDay = {};
    const day = iso => (byDay[iso] = byDay[iso] || { open: [], done: [], deadlines: [], pickups: [], todo: 0, stepOrders: [] });
    rsvOrders.forEach(o => day(o.pickup)[o.done ? 'done' : 'open'].push(o));
    // 日付つきの「やること」は、その日にも印を付ける（まだ済んでいない数）
    rsvOrders.forEach(o => rsvStepList(o).forEach(st => {
        if (!st.date) return;
        const info = day(st.date);
        if (!st.done) info.todo++;
        if (!info.stepOrders.includes(o)) info.stepOrders.push(o);
    }));
    rsvItems.forEach(it => {
        if (spParseDate(it.deadline)) day(it.deadline).deadlines.push(it);
        if (spParseDate(it.pickup)) day(it.pickup).pickups.push(it);
    });

    const cells = [];
    const lead = new Date(year, month, 1).getDay();
    for (let i = 0; i < lead; i++) cells.push('<div class="rsv-cal-cell is-blank"></div>');
    const last = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= last; d++) {
        const date = new Date(year, month, d);
        const iso = rsvIso(date);
        const info = byDay[iso];
        const classes = ['rsv-cal-cell'];
        if (date.getDay() === 0 || getJapaneseHoliday(date)) classes.push('is-sun');
        else if (date.getDay() === 6) classes.push('is-sat');
        if (iso === todayIso) classes.push('is-today');
        if (iso === rsvCalDay) classes.push('is-selected');
        const marks = [];
        const said = [];
        if (info) {
            if (info.open.length) { marks.push(`<span class="rsv-cal-mark rsv-cal-open${iso < todayIso ? ' is-overdue' : ''}">受渡${info.open.length}</span>`); said.push(`受渡前のご予約${info.open.length}件`); }
            else if (info.done.length) { marks.push(`<span class="rsv-cal-mark rsv-cal-done">済${info.done.length}</span>`); said.push(`受渡済み${info.done.length}件`); }
            if (info.todo) { marks.push(`<span class="rsv-cal-mark rsv-cal-todo${iso < todayIso ? ' is-overdue' : ''}">作業${info.todo}</span>`); said.push(`未完了の作業${info.todo}件`); }
            if (info.deadlines.length) { marks.push('<span class="rsv-cal-mark rsv-cal-deadline">締切</span>'); said.push(`予約締切${info.deadlines.length}件`); }
            if (info.pickups.length) { marks.push('<span class="rsv-cal-mark rsv-cal-pickup">受渡日</span>'); said.push(`商品の受渡日${info.pickups.length}件`); }
        }
        cells.push(`<button type="button" class="${classes.join(' ')}" data-rsv="cal-day" data-id="${iso}" aria-pressed="${iso === rsvCalDay}" aria-label="${month + 1}月${d}日${said.length ? ' ' + said.join('、') : ''}">
            <span class="rsv-cal-num">${d}</span>${marks.join('')}
        </button>`);
    }

    // 選んだ日の中身
    const sel = byDay[rsvCalDay] || { open: [], done: [], deadlines: [], pickups: [], todo: 0, stepOrders: [] };
    const lines = []
        .concat(sel.deadlines.map(it => `<div class="rsv-cal-line"><span class="rsv-cal-mark rsv-cal-deadline">締切</span>${spEscape(it.title)} の予約締切日</div>`))
        .concat(sel.pickups.map(it => `<div class="rsv-cal-line"><span class="rsv-cal-mark rsv-cal-pickup">受渡日</span>${spEscape(it.title)} の受渡日</div>`));
    const dayOrders = sel.open.concat(sel.done);
    // この日にやることがあるご予約（受渡がこの日のものは下の一覧に出るので除く）
    const stepOrders = sel.stepOrders.filter(o => !dayOrders.includes(o));
    const block = (title, list) => list.length ? `<div class="rsv-section-head">${title}</div><div class="rsv-list">${list.map(o => rsvOrderCardHtml(o, true)).join('')}</div>` : '';
    const detail = (lines.length || dayOrders.length || stepOrders.length)
        ? `${lines.join('')}${block('この日に作業があるご予約', stepOrders)}${block('この日が受渡のご予約', dayOrders)}`
        : '<div class="rsv-empty">この日の予約はありません。</div>';

    return `<div class="rsv-cal">
        <div class="rsv-cal-head">
            <button type="button" class="btn btn-secondary btn-sm" data-rsv="cal-nav" data-id="-1" aria-label="前の月">‹</button>
            <div class="rsv-cal-month">${year}年${month + 1}月</div>
            <button type="button" class="btn btn-secondary btn-sm" data-rsv="cal-nav" data-id="1" aria-label="次の月">›</button>
            <button type="button" class="btn btn-secondary btn-sm" data-rsv="cal-nav" data-id="0">今日</button>
        </div>
        <div class="rsv-cal-grid rsv-cal-week" aria-hidden="true">${'日月火水木金土'.split('').map((w, i) => `<div class="${i === 0 ? 'is-sun' : i === 6 ? 'is-sat' : ''}">${w}</div>`).join('')}</div>
        <div class="rsv-cal-grid">${cells.join('')}</div>
        <div class="rsv-cal-legend">
            <span><span class="rsv-cal-mark rsv-cal-open">受渡3</span>お客様の受渡（件数）</span>
            <span><span class="rsv-cal-mark rsv-cal-todo">作業1</span>メモの作業（未完了の数）</span>
            <span><span class="rsv-cal-mark rsv-cal-deadline">締切</span>予約商品の締切日</span>
            <span><span class="rsv-cal-mark rsv-cal-pickup">受渡日</span>予約商品の受渡日</span>
        </div>
    </div>
    <div class="rsv-list-head rsv-cal-day-head">
        <strong>${spDateLabel(rsvCalDay)}</strong>
        ${canEdit ? '<button type="button" class="btn btn-primary" data-rsv="order-add">＋ この日のご予約を追加</button>' : ''}
    </div>
    ${detail}`;
}

// フォームの二重送信を防ぎつつ保存する。失敗時はトーストを出してフォームを開いたままにする
function rsvSubmit(form, work, doneMessage) {
    if (form.dataset.busy) return;
    form.dataset.busy = '1';
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    work().then(() => {
        rsvCloseOverlay(form.closest('.rsv-overlay'));
        rsvRenderPanel();
        showToast(doneMessage);
    }).catch(err => {
        console.error('予約情報の保存に失敗:', err);
        delete form.dataset.busy;
        if (button) button.disabled = false;
        // 原因が分かるよう、フォームの中にも理由を残す（トーストはすぐ消えるため）
        const denied = err && (err.code === 'PERMISSION_DENIED' || /permission_denied/i.test(String(err.message || '')));
        const errorBox = form.querySelector('.rsv-error');
        if (errorBox) errorBox.textContent = denied
            ? '保存できませんでした（この従業員番号には書き込みの権限がありません）。'
            : '保存できませんでした。通信状況を確認して、もう一度「保存する」を押してください。';
        showToast('保存できませんでした', 'error');
    });
}

function rsvFormError(form, message, fieldName) {
    form.querySelector('.rsv-error').textContent = message;
    const field = fieldName && form.elements[fieldName];
    if (field && field.focus) field.focus();
}

// ---- 予約商品・お知らせ ----
function rsvOpenItemForm(id) {
    if (!isReservationEditor()) return;
    const it = id ? rsvItems.find(x => x.id === id) : null;
    if (id && !it) return;
    const overlay = rsvOpenOverlay(`<form class="modal rsv-modal rsv-form" novalidate>
        <div class="modal-header"><h2 class="modal-title">${it ? '予約商品・お知らせを編集' : '予約商品・お知らせを追加'}</h2><button type="button" class="modal-close" data-rsv="close" aria-label="閉じる">×</button></div>
        <div class="modal-body">
            <div class="form-group"><label>商品名・件名 <span class="rsv-req">*</span><input type="text" name="title" maxlength="60" placeholder="例: クリスマスケーキ" value="${spEscape(it ? it.title : '')}"></label></div>
            <div class="form-row">
                <div class="form-group"><label>予約締切日<input type="date" name="deadline" value="${spEscape(it && it.deadline || '')}"></label></div>
                <div class="form-group"><label>受渡日<input type="date" name="pickup" value="${spEscape(it && it.pickup || '')}"></label></div>
            </div>
            <div class="form-group"><span class="rsv-legend">重要度</span>
                <div class="rsv-radios">
                    <label><input type="radio" name="priority" value="normal"${it && it.priority === 'high' ? '' : ' checked'}> 通常</label>
                    <label><input type="radio" name="priority" value="high"${it && it.priority === 'high' ? ' checked' : ''}> 重要</label>
                </div>
            </div>
            <div class="form-group"><label>メモ（声かけの要点、注意すること など）<textarea name="memo" maxlength="500" rows="3">${spEscape(it ? it.memo || '' : '')}</textarea></label></div>
            <p class="rsv-error" role="alert"></p>
            <div class="modal-actions">
                <button type="button" class="btn btn-secondary" data-rsv="close">キャンセル</button>
                <button type="submit" class="btn btn-primary">保存する</button>
            </div>
        </div>
    </form>`);
    const form = overlay.querySelector('form');
    form.addEventListener('submit', e => { e.preventDefault(); rsvSaveItem(form, it); });
    setTimeout(() => form.elements.title.focus(), 50);
}

function rsvSaveItem(form, existing) {
    if (!isReservationEditor()) return;
    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim().slice(0, 60);
    const deadline = String(fd.get('deadline') || '');
    const pickup = String(fd.get('pickup') || '');
    if (!title) return rsvFormError(form, '商品名・件名を入力してください。', 'title');
    if ((deadline && !RSV_DATE_PATTERN.test(deadline)) || (pickup && !RSV_DATE_PATTERN.test(pickup))) return rsvFormError(form, '日付を正しく入力してください。');
    if (deadline && pickup && pickup < deadline) return rsvFormError(form, '受渡日が予約締切日より前になっています。', 'pickup');
    const item = {
        id: existing ? existing.id : rsvNewId('ri-'),
        title, deadline, pickup,
        priority: fd.get('priority') === 'high' ? 'high' : 'normal',
        memo: String(fd.get('memo') || '').trim().slice(0, 500),
        createdAt: (existing && existing.createdAt) || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedBy: rsvEditorName()
    };
    rsvSubmit(form, () => database.ref('reservationItems/' + item.id).set(item).then(() => {
        rsvItems = rsvItems.filter(x => x.id !== item.id).concat(item);
    }), existing ? '保存しました' : '追加しました');
}

function rsvDeleteItem(id) {
    const it = rsvItems.find(x => x.id === id);
    if (!it || !isReservationEditor()) return;
    if (!confirm(`「${it.title}」を削除しますか？\n元に戻せません。`)) return;
    database.ref('reservationItems/' + id).remove().then(() => {
        rsvItems = rsvItems.filter(x => x.id !== id);
        rsvRenderPanel();
        showToast('削除しました');
    }).catch(err => {
        console.error('予約商品の削除に失敗:', err);
        showToast('削除できませんでした', 'error');
    });
}

// ---- お客様のご予約 ----
// 写真は1件に複数枚入れられる（予約票が何枚かに分かれることがあるため）。
// 一覧用の小さな画像は reservationOrders/{id}/photos/{pid}、本体は reservationPhotos/{id}/{pid} に持つ
function rsvOpenOrderForm(id) {
    if (!isReservationEditor()) return;
    const o = id ? rsvOrders.find(x => x.id === id) : null;
    if (id && !o) return;
    const names = [...new Set(rsvItems.map(it => it.title))];
    const overlay = rsvOpenOverlay(`<form class="modal rsv-modal rsv-form" novalidate>
        <div class="modal-header"><h2 class="modal-title">${o ? 'お客様のご予約を編集' : 'お客様のご予約を追加'}</h2><button type="button" class="modal-close" data-rsv="close" aria-label="閉じる">×</button></div>
        <div class="modal-body">
            <div class="form-group">
                <label>予約票の写真（${RSV_MAX_PHOTOS}枚まで。まとめて選べます）<input type="file" name="photo" accept="image/*" multiple></label>
                <p class="rsv-hint">お名前や連絡先は写真で確認します。文字では入力しません。</p>
                <div class="rsv-photo-preview"></div>
            </div>
            <div class="form-group"><label>商品 <span class="rsv-req">*</span><input type="text" name="product" maxlength="60" list="rsvProductList" placeholder="例: クリスマスケーキ" autocomplete="off" value="${spEscape(o ? o.product : '')}"></label>
                <datalist id="rsvProductList">${names.map(n => `<option value="${spEscape(n)}"></option>`).join('')}</datalist>
            </div>
            <div class="form-row">
                <div class="form-group"><label>受渡日 <span class="rsv-req">*</span><input type="date" name="pickup" value="${spEscape(o ? o.pickup : (rsvSub === 'calendar' ? rsvCalDay : ''))}"></label></div>
                <div class="form-group"><label>数量<input type="number" name="qty" min="1" max="999" step="1" inputmode="numeric" value="${o ? Number(o.qty) || 1 : 1}"></label></div>
            </div>
            <div class="form-group"><label>受付日（予約を受けた日・対応日）<input type="date" name="received" value="${spEscape(o ? o.received || '' : rsvIso(new Date()))}"></label></div>
            <div class="form-group"><label>メモ（1行ごとにレ点欄が付きます）<textarea name="memo" maxlength="500" rows="4" placeholder="例:&#10;12日にご進物申込書に記入しレジ予約&#10;12/28 お客様へ確認の電話">${spEscape(o ? o.memo || '' : '')}</textarea></label>
                <p class="rsv-hint">改行で区切った1行が、レ点を付けられる1項目になります。行の頭に「12日」「12/28」と書くと、その日がカレンダーに「作業」と出ます。</p>
            </div>
            <p class="rsv-error" role="alert"></p>
            <div class="modal-actions">
                <button type="button" class="btn btn-secondary" data-rsv="close">キャンセル</button>
                <button type="submit" class="btn btn-primary">保存する</button>
            </div>
        </div>
    </form>`);
    const form = overlay.querySelector('form');
    // フォーム上の写真の並び。image を持つものが今回足した写真、持たないものは保存済みの写真
    form.rsvPhotos = o ? rsvPhotoList(o).map(p => ({ pid: p.pid, thumb: p.thumb })) : [];
    rsvRenderFormPhotos(form);
    form.elements.photo.addEventListener('change', () => rsvPickFormPhotos(form));
    form.addEventListener('submit', e => { e.preventDefault(); rsvSaveOrder(form, o); });
    setTimeout(() => form.elements.product.focus(), 50);
}

// レ点の付け外し。その1行だけを書き換える（ほかの人が同時に別のレ点を付けても消さない）
function rsvToggleStep(id, sid, box) {
    const o = rsvOrders.find(x => x.id === id);
    const list = o ? rsvStepList(o) : [];
    const index = list.findIndex(st => st.sid === sid);
    if (index < 0 || !isReservationEditor()) { box.checked = !box.checked; return; }
    const done = box.checked;
    const toStored = (st, i, isDone) => ({ text: st.text, date: st.date, done: isDone, order: i });
    // steps がまだ無い古い記録は、メモの全行をここでまとめて steps にする（1行だけ書くと残りの行が消えるため）
    const firstTime = !o.steps || Object.keys(o.steps).length === 0;
    const changes = { updatedAt: new Date().toISOString() };
    let nextSteps;
    if (firstTime) {
        nextSteps = {};
        list.forEach((st, i) => { nextSteps[st.sid] = toStored(st, i, st.sid === sid ? done : st.done); });
        changes.steps = nextSteps;
    } else {
        changes['steps/' + sid + '/done'] = done;
    }
    box.disabled = true;
    database.ref('reservationOrders/' + id).update(changes).then(() => {
        if (firstTime) o.steps = nextSteps; else o.steps[sid].done = done;
        // 開いている画面すべて（ログイン時の表示・一覧・カレンダー）の同じレ点と進捗の数を合わせる
        const steps = rsvStepList(o);
        document.querySelectorAll(`.rsv-overlay input[data-rsv="step-toggle"][data-id="${id}"][data-sid="${sid}"]`).forEach(el => {
            el.checked = done;
            el.disabled = false;
            const st = steps.find(x => x.sid === sid);
            if (st) el.closest('.rsv-step').className = rsvStepRowClass(st);
        });
        document.querySelectorAll(`.rsv-overlay .rsv-progress[data-id="${id}"]`).forEach(el => { el.textContent = rsvProgressText(steps); });
        // カレンダーの「作業」の印は件数が変わるので描き直す
        if (rsvSub === 'calendar') rsvRenderPanel();
    }).catch(err => {
        console.error('進捗の保存に失敗:', err);
        box.checked = !done;
        box.disabled = false;
        showToast('レ点を保存できませんでした', 'error');
    });
}

function rsvRenderFormPhotos(form) {
    const box = form.querySelector('.rsv-photo-preview');
    box.innerHTML = form.rsvPhotos.map(p => `<div class="rsv-photo-chip">
        <img src="${p.thumb}" alt="選んだ写真">
        <button type="button" data-rsv="photo-clear" data-id="${p.pid}" aria-label="この写真を外す">×</button>
    </div>`).join('');
}

function rsvPickFormPhotos(form) {
    const input = form.elements.photo;
    const files = Array.from(input.files || []);
    input.value = ''; // 同じ写真を選び直せるように、読み取ったら空に戻す
    if (files.length === 0) return;
    const room = RSV_MAX_PHOTOS - form.rsvPhotos.length;
    form.querySelector('.rsv-error').textContent = files.length > room
        ? `写真は1件に${RSV_MAX_PHOTOS}枚までです。${Math.max(room, 0)}枚だけ足しました。` : '';
    const picked = files.slice(0, Math.max(room, 0));
    if (picked.length === 0) return;
    form.dataset.reading = String((Number(form.dataset.reading) || 0) + 1);
    let failed = 0;
    // 1枚ずつ順に縮める（まとめて処理するとスマホでメモリが足りなくなることがある）
    picked.reduce((chain, file) => chain.then(() => Promise.all([
        compressImage(file, RSV_PHOTO_MAX_EDGE, 0.8),
        compressImage(file, RSV_THUMB_EDGE, 0.6)
    ]).then(([image, thumb]) => {
        if (!form.isConnected || form.rsvPhotos.length >= RSV_MAX_PHOTOS) return;
        form.rsvPhotos.push({ pid: rsvNewId('p'), thumb, image });
        rsvRenderFormPhotos(form);
    }).catch(() => { failed++; })), Promise.resolve()).then(() => {
        const left = (Number(form.dataset.reading) || 1) - 1;
        if (left > 0) form.dataset.reading = String(left); else delete form.dataset.reading;
        if (failed) rsvFormError(form, `${failed}枚は読み込めませんでした。別の写真で試してください。`);
    });
}

function rsvClearFormPhoto(overlay, pid) {
    const form = overlay.querySelector('form');
    if (!form || !form.rsvPhotos) return;
    form.rsvPhotos = form.rsvPhotos.filter(p => p.pid !== pid);
    rsvRenderFormPhotos(form);
}

function rsvSaveOrder(form, existing) {
    if (!isReservationEditor()) return;
    if (form.dataset.reading) return rsvFormError(form, '写真を読み込んでいます。少し待ってから保存してください。');
    const fd = new FormData(form);
    const product = String(fd.get('product') || '').trim().slice(0, 60);
    const pickup = String(fd.get('pickup') || '');
    const qty = Number(fd.get('qty'));
    if (!product) return rsvFormError(form, '商品を入力してください。', 'product');
    if (!RSV_DATE_PATTERN.test(pickup) || !spParseDate(pickup)) return rsvFormError(form, '受渡日を入力してください。', 'pickup');
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) return rsvFormError(form, '数量は1〜999で入力してください。', 'qty');
    // 受付日は空でもよい（以前に登録した分や、受けた日が分からない分のため）
    const received = String(fd.get('received') || '');
    if (received && (!RSV_DATE_PATTERN.test(received) || !spParseDate(received))) return rsvFormError(form, '受付日を正しく入力してください。', 'received');
    if (received && received > pickup) return rsvFormError(form, '受付日が受渡日より後になっています。', 'received');
    const id = existing ? existing.id : rsvNewId('ro-');
    const memo = String(fd.get('memo') || '').trim().slice(0, 500);
    // メモの各行をレ点欄にする。日付の基準は受付日（無ければ登録した日）
    const steps = rsvBuildSteps(memo, existing, received || rsvOrderBaseDate(existing) || rsvIso(new Date()));
    const list = form.rsvPhotos.slice(0, RSV_MAX_PHOTOS);
    const added = list.filter(p => p.image);
    const removed = existing ? rsvPhotoList(existing).filter(p => !list.some(x => x.pid === p.pid)) : [];
    const order = {
        id, product, pickup, qty, received,
        memo,
        done: !!(existing && existing.done),
        hasPhoto: list.length > 0,
        createdAt: (existing && existing.createdAt) || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedBy: rsvEditorName()
    };
    if (Object.keys(steps).length) order.steps = steps;
    if (list.length) {
        order.photos = {};
        list.forEach((p, i) => { order.photos[p.pid] = { thumb: p.thumb, order: i }; });
    }
    const photosRef = database.ref('reservationPhotos/' + id);
    rsvSubmit(form, async () => {
        // 写真の本体 → 一覧の順に書く（一覧に出るのに開けない状態を作らない）
        const written = [];
        try {
            for (const p of added) {
                await photosRef.child(p.pid).set(p.image);
                written.push(p.pid);
            }
            await database.ref('reservationOrders/' + id).set(order);
        } catch (err) {
            // 一覧が書けなかった時は、今回足した分の宙に浮いた写真を残さない
            written.forEach(pid => photosRef.child(pid).remove().catch(() => {}));
            throw err;
        }
        // 外した写真は本体も消す（氏名・電話番号の写った写真を残さない）
        await Promise.all(removed.map(p => photosRef.child(p.pid).remove()));
        added.forEach(p => { delete p.image; });
        rsvOrders = rsvOrders.filter(x => x.id !== id).concat(order);
        // 登録した受渡日がすぐ見えるよう、カレンダーをその日に合わせる
        const picked = spParseDate(pickup);
        rsvCalDay = pickup;
        rsvCalMonth = new Date(picked.getFullYear(), picked.getMonth(), 1);
    }, existing ? '保存しました' : '追加しました');
}

function rsvToggleDone(id) {
    const o = rsvOrders.find(x => x.id === id);
    if (!o || !isReservationEditor()) return;
    const done = !o.done;
    database.ref('reservationOrders/' + id).update({ done, updatedAt: new Date().toISOString() }).then(() => {
        o.done = done;
        rsvRenderPanel();
        showToast(done ? '受渡済みにしました' : '受渡前に戻しました');
    }).catch(err => {
        console.error('受渡済みの保存に失敗:', err);
        showToast('保存できませんでした', 'error');
    });
}

function rsvOrderLabel(o) {
    return `${o.product} × ${Number(o.qty) || 1}（受渡 ${spDateLabel(o.pickup)}）`;
}

function rsvDeleteOrder(id) {
    const o = rsvOrders.find(x => x.id === id);
    if (!o || !isReservationEditor()) return;
    if (!confirm(`「${rsvOrderLabel(o)}」を削除しますか？\n写真もすべて消え、元に戻せません。`)) return;
    // 写真の本体 → 一覧の順に消す（写真だけが残って誰にも消せなくなる状態を作らない）
    database.ref('reservationPhotos/' + id).remove()
        .then(() => database.ref('reservationOrders/' + id).remove())
        .then(() => {
            rsvOrders = rsvOrders.filter(x => x.id !== id);
            rsvRenderPanel();
            showToast('削除しました');
        }).catch(err => {
            console.error('ご予約の削除に失敗:', err);
            showToast('削除できませんでした', 'error');
        });
}

// 予約票の写真を大きく見る。その1件の写真を縦に並べ、本体は開いた時にだけ読む
function rsvOpenPhoto(id) {
    const o = rsvOrders.find(x => x.id === id);
    const photos = o ? rsvPhotoList(o) : [];
    if (photos.length === 0 || !isReservationViewer()) return;
    const canEdit = isReservationEditor();
    const overlay = rsvOpenOverlay(`<div class="modal modal-lg rsv-modal rsv-photo-modal" role="dialog" aria-modal="true" aria-label="予約票の写真">
        <div class="modal-header"><h2 class="modal-title">${spEscape(rsvOrderLabel(o))}</h2><button type="button" class="modal-close" data-rsv="close" aria-label="閉じる">×</button></div>
        <div class="modal-body">
            ${photos.map((p, i) => `<div class="rsv-photo-block" data-pid="${p.pid}">
                <div class="rsv-photo-bar">
                    <span>${photos.length > 1 ? `${i + 1} / ${photos.length}枚目` : ''}</span>
                    ${canEdit ? `<button type="button" class="btn btn-danger btn-sm" data-rsv="photo-del" data-id="${o.id}" data-pid="${p.pid}">この写真を削除</button>` : ''}
                </div>
                <div class="rsv-photo-full"><div class="rsv-empty">読み込み中…</div></div>
            </div>`).join('')}
            <div class="modal-actions"><button type="button" class="btn btn-secondary" data-rsv="close">閉じる</button></div>
        </div>
    </div>`);
    photos.forEach(p => {
        const box = overlay.querySelector(`.rsv-photo-block[data-pid="${p.pid}"] .rsv-photo-full`);
        database.ref(`reservationPhotos/${id}/${p.pid}`).once('value').then(snap => {
            if (!box.isConnected) return;
            const src = spSafeImage(snap.val());
            if (!src) { box.innerHTML = '<div class="rsv-empty">写真が見つかりませんでした。</div>'; return; }
            const img = document.createElement('img');
            img.src = src;
            img.alt = '予約票の写真';
            box.innerHTML = '';
            box.appendChild(img);
        }).catch(err => {
            console.error('予約票の写真の取得に失敗:', err);
            if (box.isConnected) box.innerHTML = '<div class="rsv-empty">写真を読み込めませんでした。</div>';
        });
    });
}

// 写真を1枚だけ消す（ご予約の記録と、ほかの写真は残す）
function rsvDeletePhoto(id, pid, overlay) {
    const o = rsvOrders.find(x => x.id === id);
    if (!o || !o.photos || !o.photos[pid] || !isReservationEditor()) return;
    if (!confirm(`「${rsvOrderLabel(o)}」のこの写真を削除しますか？\nご予約の記録は残ります。写真は元に戻せません。`)) return;
    const hasPhoto = Object.keys(o.photos).length > 1;
    database.ref(`reservationPhotos/${id}/${pid}`).remove()
        .then(() => database.ref('reservationOrders/' + id).update({ ['photos/' + pid]: null, hasPhoto, updatedAt: new Date().toISOString() }))
        .then(() => {
            delete o.photos[pid];
            o.hasPhoto = hasPhoto;
            const block = overlay.querySelector(`.rsv-photo-block[data-pid="${pid}"]`);
            if (block) block.remove();
            if (!hasPhoto) rsvCloseOverlay(overlay);
            // ログイン時の表示や一覧に出ている小さな画像も今の状態に差し替える
            document.querySelectorAll('.rsv-thumb[data-id="' + id + '"]').forEach(el => { el.outerHTML = rsvThumbHtml(o); });
            showToast('写真を削除しました');
        }).catch(err => {
            console.error('写真の削除に失敗:', err);
            showToast('削除できませんでした', 'error');
        });
}

document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('reservationBtn');
    if (btn) btn.addEventListener('click', openReservationPanel);
});
