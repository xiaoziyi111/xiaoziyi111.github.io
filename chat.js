// ============================================================
// 聊天室逻辑（完整版 + 管理后台增强）
// ============================================================
(function () {
	'use strict';

	const $ = id => document.getElementById(id);
	let currentUser = null;
	let currentProfile = null;
	let isAdmin = false;
	let currentGroupId = null;
	let groups = [];
	let realtimeChannel = null;
	let adminSelectedGroupId = null;

	// ========== 工具 ==========
	function timeStr(ts) {
		const d = new Date(ts);
		const p = n => n < 10 ? '0' + n : n;
		return `${p(d.getHours())}:${p(d.getMinutes())}`;
	}
	function esc(s) {
		return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
	}

	// ========== 认证状态 ==========
	async function checkAuth() {
		const { data: { session } } = await window.supabaseClient.auth.getSession();
		if (session?.user) {
			currentUser = session.user;
			await loadProfile();
			await initAfterLogin();
		} else {
			$('authOverlay').classList.remove('hidden');
		}
		window.supabaseClient.auth.onAuthStateChange(async (_e, session) => {
			if (session?.user) {
				currentUser = session.user;
				await loadProfile();
				await initAfterLogin();
			} else {
				currentUser = null;
				currentProfile = null;
				isAdmin = false;
				$('authOverlay').classList.remove('hidden');
			}
		});
	}

	async function loadProfile() {
		let { data } = await window.supabaseClient
			.from('profiles').select('*').eq('id', currentUser.id).maybeSingle();
		if (!data) {
			const nickname = currentUser.user_metadata?.nickname || currentUser.email.split('@')[0];
			await window.supabaseClient.from('profiles').insert({
				id: currentUser.id, nickname,
				avatar_url: currentUser.user_metadata?.avatar_url || null
			});
			({ data } = await window.supabaseClient.from('profiles').select('*').eq('id', currentUser.id).maybeSingle());
		}
		currentProfile = data;
		const { data: adminRow } = await window.supabaseClient
			.from('admins').select('user_id').eq('user_id', currentUser.id).maybeSingle();
		isAdmin = !!adminRow;
	}

	async function initAfterLogin() {
		if (!currentUser || !currentProfile) return;
		$('authOverlay').classList.add('hidden');
		$('meNickname').textContent = currentProfile.nickname || '用户';
		if (currentProfile.avatar_url) {
			$('meAvatarImg').src = currentProfile.avatar_url;
			$('meAvatarImg').style.display = 'block';
			$('meAvatarFallback').style.display = 'none';
		} else {
			$('meAvatarImg').style.display = 'none';
			$('meAvatarFallback').style.display = 'flex';
			$('meAvatarFallback').textContent = (currentProfile.nickname || '?').charAt(0).toUpperCase();
		}
		$('adminBtn').style.display = isAdmin ? 'block' : 'none';
		if (currentProfile.is_banned) {
			$('chatInputArea').style.display = 'none';
			$('bannedTip').style.display = 'block';
		} else {
			$('chatInputArea').style.display = 'flex';
			$('bannedTip').style.display = 'none';
		}
		await loadGroups();
		subscribeRealtime();
	}

	// ========== 群组 ==========
	async function loadGroups() {
		if (!currentUser?.id) { groups = []; renderGroups(); return; }
		const { data: memberships } = await window.supabaseClient
			.from('group_members').select('group_id').eq('user_id', currentUser.id);
		const ids = (memberships || []).map(m => m.group_id);
		if (!ids.length) { groups = []; renderGroups(); return; }
		const { data } = await window.supabaseClient
			.from('groups').select('*').in('id', ids).order('created_at');
		groups = data || [];
		renderGroups();
	}

	function renderGroups() {
		const el = $('groupList');
		if (!groups.length) {
			el.innerHTML = '<div class="empty-tip">还没有加入群组，点右上角 + 创建或搜索加入</div>';
			return;
		}
		el.innerHTML = groups.map(g => {
			const owner = g.owner_id === currentUser?.id;
			const tag = owner ? '我的' : (g.join_mode === 'approval' ? '需审核' : g.join_mode === 'password' ? '需密码' : '');
			return `
			<div class="group-item ${g.id === currentGroupId ? 'active' : ''}" data-id="${g.id}">
				<i class="fas fa-users"></i>
				<span>${esc(g.name)}</span>
				${tag ? `<span class="owner-tag">${tag}</span>` : ''}
			</div>`;
		}).join('');
		el.querySelectorAll('.group-item').forEach(item => {
			item.addEventListener('click', () => selectGroup(Number(item.dataset.id)));
		});
	}

	function selectGroup(id) {
		currentGroupId = id;
		const g = groups.find(x => x.id === id);
		$('chatTitle').textContent = g ? g.name : '未知群';
		$('deleteGroupBtn').style.display = (isAdmin || g?.owner_id === currentUser?.id) ? 'block' : 'none';
		renderGroups();
		loadMessages();
		loadMembers();
	}

	async function createGroup() {
		const name = $('newGroupName').value.trim();
		const mode = $('newGroupJoinMode').value;
		const pwd = $('newGroupPassword').value.trim();
		const errEl = $('createGroupError');
		errEl.textContent = '';
		if (!currentUser?.id) { errEl.textContent = '请先登录'; return; }
		if (!name) { errEl.textContent = '请输入群名称'; return; }
		if (mode === 'password' && !pwd) { errEl.textContent = '密码模式请填写加群密码'; return; }

		const { error } = await window.supabaseClient.from('groups').insert({
			name,
			owner_id: currentUser.id,
			join_mode: mode,
			join_password: mode === 'password' ? pwd : null
		});
		if (error) {
			errEl.textContent = error.message.includes('每人只能创建一个群') ? '你已创建过一个群，每人只能建一个' : error.message;
			return;
		}
		$('createGroupModal').classList.remove('show');
		$('newGroupName').value = '';
		$('newGroupPassword').value = '';
		await loadGroups();
	}

	async function deleteGroup() {
		if (!currentGroupId) return;
		if (!confirm('确定解散当前群组及所有消息？')) return;
		const { error } = await window.supabaseClient.from('groups').delete().eq('id', currentGroupId);
		if (error) { alert(error.message); return; }
		currentGroupId = null;
		$('chatTitle').textContent = '请选择一个群';
		$('messageList').innerHTML = '<div class="empty-tip">选择左侧群组开始聊天</div>';
		$('chatInputArea').style.display = 'none';
		await loadGroups();
	}

	// ========== 发现 / 加入群 ==========
	async function openDiscover() {
		$('discoverModal').classList.add('show');
		const { data: myGm } = await window.supabaseClient
			.from('group_members').select('group_id').eq('user_id', currentUser.id);
		const joined = new Set((myGm || []).map(m => m.group_id));
		const { data: all } = await window.supabaseClient
			.from('groups').select('*').order('created_at');
		const list = (all || []).filter(g => !joined.has(g.id));
		const el = $('discoverList');
		if (!list.length) { el.innerHTML = '<div class="empty-tip">没有可加入的群</div>'; return; }

		el.innerHTML = list.map(g => `
			<div class="discover-item">
				<span>${esc(g.name)}
					<small style="color:var(--text-muted)">
						${g.join_mode === 'open' ? '公开' : g.join_mode === 'approval' ? '需审核' : '需密码'}
					</small>
				</span>
				<div style="display:flex; gap:6px; align-items:center;">
					${g.join_mode === 'password' ? '<input type="password" placeholder="密码" data-pwd>' : ''}
					<button class="primary-btn" style="padding:5px 10px; font-size:12px;" data-join="${g.id}">加入</button>
				</div>
			</div>
		`).join('');

		el.querySelectorAll('[data-join]').forEach(btn => {
			btn.addEventListener('click', async () => {
				const gid = Number(btn.dataset.join);
				const g = list.find(x => x.id === gid);
				const pwdInput = btn.parentElement.querySelector('[data-pwd]');
				await joinGroup(g, pwdInput?.value || '');
			});
		});
	}

	async function joinGroup(g, pwd) {
		if (!g) return;
		if (g.join_mode === 'password' && pwd !== g.join_password) {
			alert('密码错误'); return;
		}
		if (g.join_mode === 'open' || g.join_mode === 'password') {
			const { error } = await window.supabaseClient.from('group_members').insert({
				group_id: g.id, user_id: currentUser.id, role: 'member'
			});
			if (error) { alert(error.message); return; }
			alert('已加入群聊');
			$('discoverModal').classList.remove('show');
			await loadGroups();
		} else {
			const { error } = await window.supabaseClient.from('group_requests').insert({
				group_id: g.id, user_id: currentUser.id
			});
			if (error) { alert(error.message); return; }
			alert('申请已提交，等待群主审核');
			$('discoverModal').classList.remove('show');
		}
	}

	// ========== 消息 ==========
	async function loadMessages() {
		if (!currentGroupId) return;
		const { data: msgs, error } = await window.supabaseClient
			.from('messages').select('*')
			.eq('group_id', currentGroupId)
			.order('created_at', { ascending: true })
			.limit(200);
		if (error) { console.error(error); return; }

		const userIds = [...new Set((msgs || []).map(m => m.user_id))];
		let profileMap = {};
		if (userIds.length) {
			const { data: profiles } = await window.supabaseClient
				.from('profiles').select('id, nickname, avatar_url').in('id', userIds);
			(profiles || []).forEach(p => profileMap[p.id] = p);
		}
		const enriched = (msgs || []).map(m => ({
			...m,
			profiles: profileMap[m.user_id] || { nickname: '用户', avatar_url: null }
		}));
		renderMessages(enriched);
	}

	function renderMessages(msgs) {
		const el = $('messageList');
		if (!msgs.length) {
			el.innerHTML = '<div class="empty-tip">还没有消息，来说第一句吧</div>';
			return;
		}
		el.innerHTML = msgs.map(m => {
			const mine = m.user_id === currentUser?.id;
			const nick = m.profiles?.nickname || '用户';
			const avatar = m.profiles?.avatar_url;
			const avatarHtml = avatar
				? `<img class="message-avatar" src="${esc(avatar)}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="message-avatar-fallback" style="display:none">${esc(nick.charAt(0).toUpperCase())}</div>`
				: `<div class="message-avatar-fallback">${esc(nick.charAt(0).toUpperCase())}</div>`;
			const canDelete = mine || isAdmin;
			return `
			<div class="message-row ${mine ? 'mine' : ''}" data-msg-id="${m.id}">
				${avatarHtml}
				<div class="message-content-wrap">
					<span class="message-sender">${esc(nick)} · ${timeStr(m.created_at)}</span>
					<div class="message-bubble">${esc(m.content)}</div>
					${canDelete ? `<button class="message-delete-btn" data-id="${m.id}"><i class="fas fa-trash"></i> 删除</button>` : ''}
				</div>
			</div>`;
		}).join('');
		el.querySelectorAll('.message-delete-btn').forEach(btn => {
			btn.addEventListener('click', () => deleteMessage(Number(btn.dataset.id)));
		});
		el.scrollTop = el.scrollHeight;
	}

	async function sendMessage() {
		if (!currentGroupId || !currentUser) return;
		const input = $('messageInput');
		const content = input.value.trim();
		if (!content) return;
		if (currentProfile?.is_banned) { alert('你已被封禁，无法发言'); return; }
		input.disabled = true;
		const { error } = await window.supabaseClient.from('messages').insert({
			group_id: currentGroupId,
			user_id: currentUser.id,
			content
		});
		input.disabled = false;
		if (error) { alert('发送失败：' + error.message); return; }
		input.value = '';
		input.focus();
	}

	async function deleteMessage(id) {
		if (!confirm('确定删除这条消息？')) return;
		const { error } = await window.supabaseClient.from('messages').delete().eq('id', id);
		if (error) { alert('删除失败：' + error.message); return; }
		await loadMessages();
	}

	// ========== 成员与入群申请 ==========
	async function loadMembers() {
		if (!currentGroupId) return;
		const { data: gms } = await window.supabaseClient
			.from('group_members')
			.select('user_id, role, profiles:user_id(nickname, avatar_url, is_banned)')
			.eq('group_id', currentGroupId);
		const el = $('memberList');
		if (!gms?.length) { el.innerHTML = '<div class="empty-tip">暂无成员</div>'; }
		else {
			el.innerHTML = gms.map(m => {
				const p = m.profiles || {};
				return `
				<div class="member-item">
					${p.avatar_url ? `<img class="avatar-sm" src="${esc(p.avatar_url)}">` : `<div class="avatar-fallback">${esc((p.nickname || '?').charAt(0).toUpperCase())}</div>`}
					<span>${esc(p.nickname || '用户')}</span>
					${m.role === 'owner' ? '<span class="owner-tag">群主</span>' : ''}
					${p.is_banned ? '<span class="banned-tag">已封</span>' : ''}
				</div>`;
			}).join('');
		}
		loadRequests();
	}

	async function loadRequests() {
		if (!currentGroupId) return;
		const group = groups.find(g => g.id === currentGroupId);
		const el = $('requestList');
		if (!group || group.owner_id !== currentUser.id) {
			el.innerHTML = '<div class="empty-tip">仅群主可见</div>'; return;
		}
		const { data } = await window.supabaseClient
			.from('group_requests')
			.select('*, profiles:user_id(nickname)')
			.eq('group_id', currentGroupId).eq('status', 'pending');
		if (!data?.length) { el.innerHTML = '<div class="empty-tip">暂无申请</div>'; return; }
		el.innerHTML = data.map(r => `
			<div class="request-item">
				<span>${esc(r.profiles?.nickname || '用户')} 申请加入</span>
				<div class="actions">
					<button class="approve" data-approve="${r.id}">通过</button>
					<button class="reject" data-reject="${r.id}">拒绝</button>
				</div>
			</div>
		`).join('');
		el.querySelectorAll('[data-approve]').forEach(b => b.addEventListener('click', () => handleRequest(Number(b.dataset.approve), 'approved')));
		el.querySelectorAll('[data-reject]').forEach(b => b.addEventListener('click', () => handleRequest(Number(b.dataset.reject), 'rejected')));
	}

	async function handleRequest(reqId, status) {
		const { data: req } = await window.supabaseClient
			.from('group_requests').select('*').eq('id', reqId).maybeSingle();
		if (!req) return;
		if (status === 'approved') {
			const { error } = await window.supabaseClient.from('group_members').insert({
				group_id: req.group_id, user_id: req.user_id, role: 'member'
			});
			if (error && !String(error.message).includes('duplicate')) {
				alert('操作失败：' + error.message); return;
			}
		}
		await window.supabaseClient.from('group_requests').update({ status }).eq('id', reqId);
		await loadRequests();
		await loadMembers();
	}

	// ========== Realtime ==========
	function subscribeRealtime() {
		if (realtimeChannel) window.supabaseClient.removeChannel(realtimeChannel);
		realtimeChannel = window.supabaseClient
			.channel('chat-room')
			.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, payload => {
				if (payload.new.group_id === currentGroupId) loadMessages();
			})
			.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, payload => {
				if (payload.old.group_id === currentGroupId) loadMessages();
			})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, () => {
				loadGroups();
			})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'group_members' }, payload => {
				if (payload.new?.group_id === currentGroupId || payload.old?.group_id === currentGroupId) loadMembers();
				loadGroups();
			})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'group_requests' }, payload => {
				if (payload.new?.group_id === currentGroupId || payload.old?.group_id === currentGroupId) loadRequests();
			})
			.subscribe();
	}

	// ========== 管理后台 ==========
	async function openAdmin() {
		if (!isAdmin) return;
		$('adminModal').classList.add('show');
		adminSelectedGroupId = null;
		await loadAdminData();
	}

	async function loadAdminData() {
		// 群组列表
		const { data: gs } = await window.supabaseClient
			.from('groups').select('*').order('created_at');
		$('adminGroupsList').innerHTML = (gs || []).map(g => `
			<div class="admin-item">
				<span><i class="fas fa-users"></i> ${esc(g.name)}
					<small style="color:var(--text-muted)">(${g.join_mode === 'open' ? '公开' : g.join_mode === 'approval' ? '需审核' : '需密码'})</small>
				</span>
				<div style="display:flex; gap:6px;">
					<button data-manage="${g.id}" style="color:var(--primary); border-color:var(--primary);">管理成员</button>
					<button data-group-id="${g.id}">解散</button>
				</div>
			</div>
		`).join('') || '<div class="empty-tip">暂无群组</div>';

		$('adminGroupsList').querySelectorAll('[data-manage]').forEach(b => {
			b.addEventListener('click', () => {
				adminSelectedGroupId = Number(b.dataset.manage);
				const g = (gs || []).find(x => x.id === adminSelectedGroupId);
				$('adminSelectedGroupName').textContent = g ? `— ${g.name}` : '';
				loadAdminMembers();
			});
		});
		$('adminGroupsList').querySelectorAll('[data-group-id]').forEach(b => {
			b.addEventListener('click', async () => {
				if (!confirm('确定解散该群及所有消息、成员、申请？')) return;
				await window.supabaseClient.from('groups').delete().eq('id', Number(b.dataset.groupId));
				if (adminSelectedGroupId === Number(b.dataset.groupId)) {
					adminSelectedGroupId = null;
					$('adminSelectedGroupName').textContent = '';
					$('adminMembersList').innerHTML = '<div class="empty-tip">点上方某个群的「管理成员」</div>';
				}
				await loadAdminData();
				await loadGroups();
			});
		});

		// 用户列表
		const { data: users } = await window.supabaseClient
			.from('profiles').select('*').order('created_at');
		$('adminUsersList').innerHTML = (users || []).map(u => `
			<div class="admin-item">
				<span>${esc(u.nickname)} <small style="color:var(--text-muted)">${esc(u.id.slice(0, 8))}</small>
					${u.is_banned ? '<span class="banned-tag">已封</span>' : ''}
				</span>
				<button class="${u.is_banned ? 'unban' : 'ban'}" data-uid="${u.id}" data-banned="${u.is_banned}">
					${u.is_banned ? '解封' : '封禁'}
				</button>
			</div>
		`).join('');

		$('adminUsersList').querySelectorAll('button').forEach(b => {
			b.addEventListener('click', async () => {
				const uid = b.dataset.uid;
				const banned = b.dataset.banned === 'true';
				await window.supabaseClient.from('profiles').update({ is_banned: !banned }).eq('id', uid);
				await loadAdminData();
			});
		});
	}

	async function loadAdminMembers() {
		if (!adminSelectedGroupId) return;
		const el = $('adminMembersList');
		el.innerHTML = '<div class="empty-tip">加载中...</div>';

		const { data: gms, error } = await window.supabaseClient
			.from('group_members')
			.select('user_id, role, joined_at, profiles:user_id(nickname, is_banned)')
			.eq('group_id', adminSelectedGroupId);
		if (error) { el.innerHTML = `<div class="empty-tip">加载失败：${esc(error.message)}</div>`; return; }
		if (!gms?.length) { el.innerHTML = '<div class="empty-tip">该群暂无成员</div>'; return; }

		el.innerHTML = gms.map(m => {
			const p = m.profiles || {};
			return `
			<div class="admin-item">
				<span>${esc(p.nickname || '用户')}
					${m.role === 'owner' ? '<span class="owner-tag">群主</span>' : ''}
					${p.is_banned ? '<span class="banned-tag">已封</span>' : ''}
				</span>
				<div style="display:flex; gap:6px;">
					${m.role !== 'owner' ? `<button data-kick="${m.user_id}">踢出</button>` : ''}
					<button data-toggle-ban="${m.user_id}" data-banned="${p.is_banned}">
						${p.is_banned ? '解封' : '封禁'}
					</button>
				</div>
			</div>`;
		}).join('');

		el.querySelectorAll('[data-kick]').forEach(b => {
			b.addEventListener('click', async () => {
				if (!confirm('确定把该成员踢出群？')) return;
				const { error } = await window.supabaseClient
					.from('group_members').delete()
					.eq('group_id', adminSelectedGroupId).eq('user_id', b.dataset.kick);
				if (error) { alert('踢出失败：' + error.message); return; }
				await loadAdminMembers();
				await loadGroups();
			});
		});
		el.querySelectorAll('[data-toggle-ban]').forEach(b => {
			b.addEventListener('click', async () => {
				const uid = b.dataset.toggleBan;
				const banned = b.dataset.banned === 'true';
				await window.supabaseClient.from('profiles').update({ is_banned: !banned }).eq('id', uid);
				await loadAdminMembers();
				await loadAdminData();
			});
		});
	}

	// ========== 认证表单 ==========
	function bindAuth() {
		document.querySelectorAll('.auth-tab').forEach(tab => {
			tab.addEventListener('click', () => {
				document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
				tab.classList.add('active');
				const isLogin = tab.dataset.auth === 'login';
				$('loginForm').style.display = isLogin ? 'flex' : 'none';
				$('registerForm').style.display = isLogin ? 'none' : 'flex';
			});
		});
		$('loginForm').addEventListener('submit', async e => {
			e.preventDefault();
			const err = $('loginError'); err.textContent = '';
			const btn = e.target.querySelector('button[type=submit]');
			btn.disabled = true; btn.textContent = '登录中...';
			const { error } = await window.supabaseClient.auth.signInWithPassword({
				email: $('loginEmail').value.trim(),
				password: $('loginPassword').value
			});
			btn.disabled = false; btn.textContent = '登录';
			if (error) err.textContent = error.message;
		});
		$('registerForm').addEventListener('submit', async e => {
			e.preventDefault();
			const err = $('registerError'); err.textContent = '';
			const btn = e.target.querySelector('button[type=submit]');
			const email = $('registerEmail').value.trim();
			const password = $('registerPassword').value;
			const nickname = $('registerNickname').value.trim();
			const avatar = $('registerAvatar').value.trim();
			if (password.length < 6) { err.textContent = '密码至少6位'; return; }
			if (!nickname) { err.textContent = '请填写昵称'; return; }
			btn.disabled = true; btn.textContent = '注册中...';
			const { error } = await window.supabaseClient.auth.signUp({
				email, password,
				options: { data: { nickname, avatar_url: avatar || null } }
			});
			btn.disabled = false; btn.textContent = '注册';
			if (error) err.textContent = error.message;
			else err.textContent = '注册成功！若已开启邮箱验证请查收邮件';
		});
	}

	// ========== 事件绑定 ==========
	function bindEvents() {
		$('createGroupBtn').addEventListener('click', () => {
			$('createGroupError').textContent = '';
			$('createGroupModal').classList.add('show');
		});
		$('closeCreateGroupModal').addEventListener('click', () => $('createGroupModal').classList.remove('show'));
		$('confirmCreateGroup').addEventListener('click', createGroup);
		$('deleteGroupBtn').addEventListener('click', deleteGroup);

		$('newGroupJoinMode').addEventListener('change', () => {
			$('newGroupPassword').style.display = $('newGroupJoinMode').value === 'password' ? 'block' : 'none';
		});

		$('discoverGroupsBtn').addEventListener('click', openDiscover);
		$('closeDiscoverModal').addEventListener('click', () => $('discoverModal').classList.remove('show'));

		$('sendBtn').addEventListener('click', sendMessage);
		$('messageInput').addEventListener('keydown', e => {
			if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
		});

		$('adminBtn').addEventListener('click', openAdmin);
		$('closeAdminModal').addEventListener('click', () => $('adminModal').classList.remove('show'));

		['createGroupModal', 'discoverModal', 'adminModal'].forEach(id => {
			$(id)?.addEventListener('click', e => {
				if (e.target === e.currentTarget) e.currentTarget.classList.remove('show');
			});
		});
	}

	// ========== 启动 ==========
	window.addEventListener('supabase-ready', () => {
		bindAuth();
		bindEvents();
		checkAuth();
	});
})();