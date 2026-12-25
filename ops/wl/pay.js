/**
 * 0xSIM 支付页注入脚本（由 nginx sub_filter 注入到 pay.0xsim.shop 的 checkout 页面）
 *
 * 背景（已实测确认）：
 *  1. BEpusdt 的 official checkout 只内置 zh.json / en.json 两个语言包，
 *     没有 zh-Hant.json（404），繁体无法逐字对应。
 *  2. checkout.js 的 detectLang() 只看 navigator.language，
 *     完全不读 URL 参数，也不读 localStorage，所以「支付页跟随商店语言」原本做不到。
 *  3. 旧版脚本调用 i18next.changeLanguage("zh-CN") 有两个问题：
 *     - 语言码对不上（BEpusdt 资源名是 zh / en）；
 *     - 执行时机在 checkout.js 的 i18next.init() 之前，那一刻还没有任何语言包，
 *       i18next 取不到翻译会直接回落到 key（页面上出现 "pageTitle" 这类原始 key）。
 *  4. checkout 页面初始把 selectionStage / paymentStage 都设成 display:none，
 *     只有 /api/v1/pay/info 返回后才显示；接口报错（例如订单已失效）时
 *     两个区块永远不显示，用户看到的是一整块空白灰色背景。
 *
 * 本脚本负责三件事：
 *  A. 语言：按「URL ?lang= → 浏览器语言 → 兜底 zh」决定目标语言，
 *     自行拉取对应语言包，注入 i18next，并强制保持（覆盖 checkout.js 的 init/changeLanguage）。
 *     繁体统一回落到简体 zh（BEpusdt 没有繁体包），这一点需要站长知悉。
 *  B. 首屏：立刻盖一层带加载态的浮层，避免「白/灰屏几秒」；
 *     若订单确实不可用，浮层切换成明确错误提示 + 返回商店的入口。
 *  C. 品牌：沿用旧行为（隐藏 BEpusdt logo 与 footer，文案标题用 0xSIM 支付），
 *     但标题随语言切换。
 *
 * 约束：不修改 BEpusdt 二进制、收款地址、通道配置；只在页面层做增强。
 */
(function () {
    'use strict';

    var SHOP_URL = 'https://0xsim.shop/';

    var LABELS = {
        zh: {
            loading: '正在加载支付订单…',
            errorTitle: '支付订单不可用',
            back: '返回商店'
        },
        en: {
            loading: 'Loading payment order…',
            errorTitle: 'Payment order unavailable',
            back: 'Back to store'
        }
    };

    var TARGET = 'zh';
    var overlayEl = null;
    var overlayState = 'loading';   // loading | error | done
    var bundleLoading = false;
    var pollTimer = null;
    var hardTimeout = null;

    /* ---------------------------------------------------------- 基础工具 */

    function label(key) {
        var pack = LABELS[TARGET] || LABELS.zh;
        return pack[key] || LABELS.zh[key];
    }

    /** 只识别 BEpusdt 实际存在的两个语言包：zh / en */
    function normLang(raw) {
        var v = String(raw == null ? '' : raw).toLowerCase().trim();
        if (!v) return '';
        if (v.indexOf('zh') === 0) return 'zh';   // zh / zh-cn / zh-tw / zh-hant → zh（无繁体包）
        if (v.indexOf('en') === 0) return 'en';
        return '';
    }

    /**
     * 目标语言优先级：
     *   1. URL ?lang=  —— 商城跳转到收银台时必带，是跨域唯一可靠通道
     *   2. 浏览器语言   —— 直接打开收银台链接时的兜底
     *   3. zh           —— 最后的兜底
     * 注意：pay.0xsim.shop 与 0xsim.shop 不同源，读不到商城的 localStorage.locale。
     */
    function detectTarget() {
        var q = '';
        try {
            q = new URLSearchParams(window.location.search).get('lang') || '';
        } catch (e) { /* 老浏览器忽略 */ }
        var n = normLang(q);
        if (n) return n;
        n = normLang(navigator.language);
        if (n) return n;
        return 'zh';
    }

    function bundleUrl(lang) {
        return '/checkout/official/assets/locales/' + lang + '.json';
    }

    /* ------------------------------------------------- A. 语言强制保持 */

    function bundleLoaded() {
        try {
            return !!(window.i18next && window.i18next.store && window.i18next.store.data &&
                window.i18next.store.data[TARGET]);
        } catch (e) {
            return false;
        }
    }

    /** i18next 尚未 init 时 addResourceBundle / changeLanguage 会抛错，必须先判断 */
    function i18nReady() {
        try {
            return !!(window.i18next && window.i18next.isInitialized);
        } catch (e) {
            return false;
        }
    }

    function applyTitle() {
        var text = TARGET === 'en' ? '0xSIM Payment' : '0xSIM 支付';
        try { document.title = text; } catch (e) { /* ignore */ }
        try {
            document.documentElement.style.setProperty('--ox-title', text);
        } catch (e) { /* ignore */ }
    }

    function applyTranslation() {
        if (!window.i18next) return;
        try {
            window.i18next.changeLanguage(TARGET);
        } catch (e) { /* ignore */ }
        try {
            if (window.Payment && window.Payment.applyI18n) window.Payment.applyI18n();
        } catch (e) { /* ignore */ }
        // applyI18n 会把 document.title 改回 BEpusdt 自己的标题，这里再盖回来
        applyTitle();
    }

    /** 强制 i18next 永远使用 TARGET，并拦截 checkout.js 的 init/changeLanguage */
    function patchI18n() {
        var i = window.i18next;
        if (!i) return;
        if (!i.__oxPatched) {
            i.__oxPatched = true;

            var origChange = i.changeLanguage ? i.changeLanguage.bind(i) : null;
            if (origChange) {
                i.changeLanguage = function (lng, cb) {
                    // checkout.js 的 switchLang 只允许 zh/en；这里统一按商店语言
                    return origChange(TARGET, cb);
                };
            }

            var origInit = i.init ? i.init.bind(i) : null;
            if (origInit) {
                i.init = function (opts, cb) {
                    var wrapped = function (err, t) {
                        // init 会把语言重置为 detectLang() 的结果，之后再统一纠正
                        setTimeout(forceLang, 30);
                        if (cb) cb(err, t);
                    };
                    return origInit(opts, wrapped);
                };
            }
        }

        if (window.Payment && !window.Payment.__oxPatched) {
            window.Payment.__oxPatched = true;
            var origApply = window.Payment.applyI18n;
            if (origApply) {
                window.Payment.applyI18n = function () {
                    var r = origApply.apply(window.Payment, arguments);
                    applyTitle();
                    return r;
                };
            }
        }
    }

    function forceLang() {
        patchI18n();
        if (!window.i18next) return;
        // i18next.init() 尚未完成时，addResourceBundle / changeLanguage 都会抛错；
        // 此时直接返回，等 init 包装器回调里再强制一次。
        if (!i18nReady()) return;
        if (!bundleLoaded()) {
            if (!bundleLoading) {
                bundleLoading = true;
                fetch(bundleUrl(TARGET))
                    .then(function (r) { return r.json(); })
                    .then(function (d) {
                        window.i18next.addResourceBundle(TARGET, 'translation', d, true, true);
                        bundleLoading = false;
                        forceLang();
                    })
                    .catch(function () {
                        bundleLoading = false;
                        // 拉取失败就退回 checkout.js 自己加载的语言包
                        applyTranslation();
                    });
            }
            return;
        }
        applyTranslation();
    }

    /* ------------------------------------------------- B. 首屏 / 错误态 */

    function ensureOverlay() {
        if (overlayEl) return overlayEl;
        var el = document.createElement('div');
        el.id = 'ox-pay-overlay';
        el.setAttribute('style', [
            'position:fixed', 'inset:0', 'z-index:99999',
            'background:#F7F3EA',
            'display:flex', 'align-items:center', 'justify-content:center',
            'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif'
        ].join(';'));
        el.innerHTML =
            '<div style="text-align:center;max-width:320px;padding:0 24px">' +
            '<div id="ox-spinner" style="width:34px;height:34px;margin:0 auto 16px;border:3px solid rgba(0,0,0,.12);border-top-color:#B4633A;border-radius:50%;animation:oxspin .8s linear infinite"></div>' +
            '<div id="ox-msg" style="font-size:15px;font-weight:700;color:#0B0B0B;line-height:1.5"></div>' +
            '<div id="ox-detail" style="display:none;margin-top:8px;font-size:13px;color:#565574;line-height:1.5"></div>' +
            '<div id="ox-actions" style="display:none;margin-top:18px">' +
            '<a href="' + SHOP_URL + '" id="ox-back" style="display:inline-block;background:#B4633A;color:#FFFDF8;text-decoration:none;font-size:14px;font-weight:700;padding:10px 20px;border-radius:999px">' +
            '返回商店</a></div>' +
            '<style>@keyframes oxspin{to{transform:rotate(360deg)}}</style>' +
            '</div>';
        (document.body || document.documentElement).appendChild(el);
        overlayEl = el;
        return el;
    }

    function setOverlayText(text) {
        var el = document.getElementById('ox-msg');
        if (el) el.textContent = text;
    }

    function hideOverlay() {
        if (overlayState === 'done') return;
        overlayState = 'done';
        if (overlayEl && overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl);
        overlayEl = null;
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (hardTimeout) { clearTimeout(hardTimeout); hardTimeout = null; }
    }

    function showError(detail) {
        if (overlayState === 'done') return;
        overlayState = 'error';
        ensureOverlay();
        var spinner = document.getElementById('ox-spinner');
        if (spinner) spinner.style.display = 'none';
        setOverlayText(label('errorTitle'));
        var detailEl = document.getElementById('ox-detail');
        if (detailEl) {
            detailEl.textContent = detail || '';
            detailEl.style.display = detail ? 'block' : 'none';
        }
        var back = document.getElementById('ox-back');
        if (back) back.textContent = label('back');
        var actions = document.getElementById('ox-actions');
        if (actions) actions.style.display = 'block';
    }

    function isVisible(el) {
        if (!el) return false;
        var st = el.style && el.style.display;
        if (st === 'none') return false;
        var rect = el.getBoundingClientRect();
        return !!(rect.width || rect.height);
    }

    function anyContentVisible() {
        return isVisible(document.getElementById('selectionStage')) ||
            isVisible(document.getElementById('paymentStage')) ||
            isVisible(document.getElementById('successModal')) ||
            isVisible(document.getElementById('confirmingModal'));
    }

    function toastErrorText() {
        var toast = document.getElementById('cmusToast');
        if (!toast) return '';
        var cls = toast.className || '';
        if (cls.indexOf('error') === -1) return '';
        return (toast.textContent || '').trim();
    }

    function watchContent() {
        var ids = ['selectionStage', 'paymentStage', 'successModal', 'confirmingModal'];
        var observer = new MutationObserver(function () {
            if (anyContentVisible()) hideOverlay();
        });
        ids.forEach(function (id) {
            var el = document.getElementById(id);
            if (el) observer.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
        });
    }

    function startContentWatch() {
        ensureOverlay();
        setOverlayText(label('loading'));

        watchContent();

        // 轮询：内容出现就撤掉浮层；接口报错立刻切错误态
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(function () {
            if (anyContentVisible()) {
                hideOverlay();
                return;
            }
            var err = toastErrorText();
            if (err) {
                showError(err);
            }
        }, 200);

        // 兜底：一直没有内容也不要一直转圈
        if (hardTimeout) clearTimeout(hardTimeout);
        hardTimeout = setTimeout(function () {
            if (overlayState === 'loading') {
                showError(toastErrorText());
            }
        }, 6000);
    }

    /* ------------------------------------------------- C. 品牌样式 */

    function injectBrandStyle() {
        if (document.getElementById('ox-brand-style')) return;
        var st = document.createElement('style');
        st.id = 'ox-brand-style';
        st.textContent =
            '.footer-powered{display:none!important}' +
            '.brand{display:none!important}' +
            '.card-header::before{content:var(--ox-title,"0xSIM 支付");display:block;font-weight:800;font-size:20px;color:#0B0B0B;letter-spacing:-.01em;margin-bottom:4px}' +
            'html,body{background:#F7F3EA!important;color:#0B0B0B!important;font-family:Rubik,Nunito Sans,system-ui,sans-serif!important}' +
            'body{background-image:none!important}' +
            '.card,.checkout-card,.container,.main-card{background:#FFFDF8!important;border:1px solid #DED6C7!important;box-shadow:none!important}' +
            '.amount,.pay-amount,#amount,.price{color:#B4633A!important}' +
            'button,.btn,a.btn{background:#B4633A!important;border-color:#B4633A!important;color:#FFFDF8!important}' +
            '.help-btn,.icon-help,[aria-label*="help" i],[title*="help" i]{color:#B4633A!important;cursor:pointer!important}';
        (document.head || document.documentElement).appendChild(st);
        wirePayHelp();
        showStoreOrderNo();
    }

    function shopOrderNoFromQuery() {
        try {
            var q = new URLSearchParams(window.location.search);
            var raw = q.get('shop_order_no') || q.get('order_no') || '';
            raw = String(raw || '').trim();
            // 收银台 URL 路径是 trade_id；order_id / out_trade_no 即使出现也是网关商户号 DJP，不能改前缀冒充 DJ。
            if (/^DJ/i.test(raw) && !/^DJP/i.test(raw)) return raw;
            return '';
        } catch (e) { return ''; }
    }

    function renderStoreOrderNo(no) {
        if (!no || document.getElementById('ox-store-order')) return;
        var host = document.querySelector('.card-header, .card, body');
        if (!host) return;
        var el = document.createElement('div');
        el.id = 'ox-store-order';
        el.style.cssText = 'margin:8px 0 12px;font-size:13px;color:#3A352C';
        var label = TARGET === 'en' ? 'Store order No: ' : '商城订单号：';
        el.textContent = label + no;
        host.appendChild(el);
    }

    function showStoreOrderNo() {
        var no = shopOrderNoFromQuery();
        if (no) {
            renderStoreOrderNo(no);
            return;
        }
        // 旧链接没有 shop_order_no 时，页面上的商户订单是 DJP，不能显示成 DJ。
        var merchant = document.getElementById('orderIdS') || document.getElementById('orderIdQ');
        var merchantNo = merchant ? String(merchant.textContent || '').trim() : '';
        if (/^DJP/i.test(merchantNo) && !document.getElementById('ox-store-order-hint')) {
            var host = document.querySelector('.card-header, .card, body');
            if (!host) return;
            var hint = document.createElement('div');
            hint.id = 'ox-store-order-hint';
            hint.style.cssText = 'margin:8px 0 12px;font-size:13px;color:#3A352C';
            hint.textContent = TARGET === 'en'
                ? 'Look up the order on 0xsim.shop with the DJ store order number, not this DJP payment number.'
                : '查单请使用商城订单号 DJ，不要使用本页的支付单号 DJP。';
            host.appendChild(hint);
        }
    }

    function wirePayHelp() {
        var nodes = document.querySelectorAll('.help-btn, .icon-help, [aria-label*="help" i], [title*="help" i], .fa-question, .bi-question');
        Array.prototype.forEach.call(nodes, function(el){
            if (el.dataset.oxHelp) return;
            el.dataset.oxHelp = '1';
            el.style.cursor = 'pointer';
            el.addEventListener('click', function(ev){
                ev.preventDefault();
                window.open('https://t.me/SIMCard_Niko', '_blank', 'noopener');
            });
        });
        if (!document.getElementById('ox-pay-help')) {
            var a = document.createElement('a');
            a.id = 'ox-pay-help';
            a.href = 'https://t.me/SIMCard_Niko';
            a.target = '_blank';
            a.rel = 'noopener';
            a.textContent = TARGET === 'en' ? 'Help' : '客服帮助';
            a.style.cssText = 'position:fixed;top:14px;right:14px;z-index:100000;background:#B4633A;color:#FFFDF8;text-decoration:none;border-radius:999px;padding:8px 14px;font-size:13px;font-weight:700';
            document.body.appendChild(a);
        }
    }

    /* ------------------------------------------------- 启动 */

    TARGET = detectTarget();
    applyTitle();
    injectBrandStyle();
    patchI18n();
    forceLang();

    // 脚本以 defer 注入，DOM 已解析完成：立刻挂上浮层，把「白屏几秒」变成加载态。
    startContentWatch();
    forceLang();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            startContentWatch();
            forceLang();
        });
    }
    // 兜底重试：i18next.init 可能比本脚本晚，微延迟后多纠正几次
    setTimeout(forceLang, 200);
    setTimeout(forceLang, 800);
    setTimeout(forceLang, 2000);
})();
