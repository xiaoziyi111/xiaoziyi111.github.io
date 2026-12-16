// ============================================================
// 背景跳动代码雨（Matrix 风格）
// - 深色主题：代码绿字符
// - 浅色主题：天蓝字符
// 颜色随主题切换实时更新
// ============================================================
(function () {
	'use strict';

	const CHARS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789ABCDEFabcdef{}[]()<>/\\|=+-*&^%$#@!?;:';
	const FONT_SIZE = 16;

	let canvas, ctx, columns, drops, width, height;
	let animationId = null;
	let color = '#39d353';       // 默认深色主题的代码绿
	let trailColor = 'rgba(0,0,0,0.08)'; // 拖尾淡出色（深色）
	let lastFrameTime = 0;
	const FRAME_INTERVAL = 55;   // 帧间隔（ms），控制跳动速度

	function randomChar() {
		return CHARS.charAt(Math.floor(Math.random() * CHARS.length));
	}

	function resize() {
		width = canvas.width = window.innerWidth * window.devicePixelRatio;
		height = canvas.height = window.innerHeight * window.devicePixelRatio;
		canvas.style.width = window.innerWidth + 'px';
		canvas.style.height = window.innerHeight + 'px';
		ctx.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);

		const cols = Math.floor(window.innerWidth / FONT_SIZE);
		columns = cols;
		// 每列随机初始位置（-1 表示从顶部开始）
		drops = new Array(cols).fill(0).map(() => Math.floor(Math.random() * -50));
	}

	function setThemeColors(isDark) {
		if (isDark) {
			color = '#39d353';                 // 代码绿
			trailColor = 'rgba(0, 0, 0, 0.09)'; // 黑底淡出
		} else {
			color = '#0ea5e9';                 // 天蓝
			trailColor = 'rgba(255, 255, 255, 0.10)'; // 白底淡出
		}
	}

	function draw(timestamp) {
		animationId = requestAnimationFrame(draw);

		if (timestamp - lastFrameTime < FRAME_INTERVAL) return;
		lastFrameTime = timestamp;

		// 拖尾淡出
		ctx.fillStyle = trailColor;
		ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

		ctx.font = FONT_SIZE + 'px "Courier New", monospace';
		ctx.fillStyle = color;

		for (let i = 0; i < columns; i++) {
			// 每帧以一定概率让某些列“跳动”跳过，制造不均匀感
			if (Math.random() < 0.05) continue;

			const x = i * FONT_SIZE;
			const y = drops[i] * FONT_SIZE;
			const ch = randomChar();

			// 头部字符更亮
			ctx.globalAlpha = 1;
			ctx.fillText(ch, x, y);

			// 头部下一个位置偶尔画一个更亮的字符模拟“跳动”
			if (Math.random() < 0.15) {
				ctx.globalAlpha = 0.55;
				ctx.fillText(randomChar(), x, y + FONT_SIZE);
				ctx.globalAlpha = 1;
			}

			// 下移
			if (y > window.innerHeight && Math.random() > 0.975) {
				drops[i] = 0;
			} else {
				drops[i]++;
			}
		}
	}

	function start() {
		canvas = document.getElementById('matrixBg');
		if (!canvas) return;
		ctx = canvas.getContext('2d');

		const isDark = document.body.classList.contains('dark-theme');
		setThemeColors(isDark);
		resize();

		window.addEventListener('resize', resize);

		// 主题变化时同步颜色
		const observer = new MutationObserver(() => {
			setThemeColors(document.body.classList.contains('dark-theme'));
		});
		observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });

		animationId = requestAnimationFrame(draw);
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', start);
	} else {
		start();
	}

	// 暴露控制接口
	window.MatrixBg = {
		setThemeColors,
		stop() {
			if (animationId) cancelAnimationFrame(animationId);
			animationId = null;
		}
	};
})();