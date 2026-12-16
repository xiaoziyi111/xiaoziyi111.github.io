// ============================================================
// Supabase 配置 —— 请替换为你自己项目的 URL 和 anon key
// 获取位置：Supabase 控制台 → Project Settings → API
// ============================================================
window.SUPABASE_URL = 'https://zsdyfxidzhamoeveifbw.supabase.co';
window.SUPABASE_ANON_KEY = 'sb_publishable_GK2evWTULvnwVaz4rNwOBg_Imp5h4fi';

// 加载 Supabase JS SDK（CDN）
(function loadSupabaseSDK() {
	const script = document.createElement('script');
	script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
	script.onload = () => {
		if (window.supabase && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
			window.supabaseClient = window.supabase.createClient(
				window.SUPABASE_URL,
				window.SUPABASE_ANON_KEY
			);
			window.dispatchEvent(new Event('supabase-ready'));
		}
	};
	document.head.appendChild(script);
})();