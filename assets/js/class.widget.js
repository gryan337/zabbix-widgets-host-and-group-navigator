

class CWidgetHostAndGroupNavigator extends CWidget {

	/**
	 * Host navigator instance.
	 *
	 * @type {CHostNavigator|null}
	 */
	#host_navigator = null;

	/**
	 * @type {Array}
	 */
	#hosts = [];

	/**
	 * Listeners of host navigator widget.
	 *
	 * @type {Object}
	 */
	#listeners = {};

	/**
	 * Scroll amount of contents.
	 *
	 * @type {number}
	 */
	#contents_scroll_top = 0;

	/**
	 * ID of selected host.
	 *
	 * @type {string|null}
	 */
	#selected_hostid = null;

	/**
	 * ID of selected group.
	 *
	 * @type {string|null}
	 */
	#selected_groupid = null;

	/**
	 * Which selection the user last interacted with. Drives the header-pin button label
	 * when both a host and a group are live (recency wins). Null until first user click,
	 * so cookie-restored state falls back to specificity (host > group).
	 *
	 * @type {'host'|'group'|null}
	 */
	#last_select_kind = null;

	/**
	 * CSRF token for navigation.tree.toggle action.
	 *
	 * @type {string|null}
	 */
	#csrf_token = null;

	/**
	 * CSRF token scoped to the selection-store action (module controllers validate CSRF
	 * against the full action name, not the generic 'widget' scope).
	 *
	 * @type {string|null}
	 */
	#selection_csrf = null;

	#refInHosts = false;
	#last_seen_profile_hostid = null;
	#last_seen_profile_groupid = null;
	#programmatic_select = false;

	// Last values sent per channel; identical re-sends are suppressed so passive refresh
	// paths don't force downstream widgets to reload every tick (itemnav #last_broadcast twin).
	#last_broadcast_hostid = null;
	#last_broadcast_groupid = null;

	#isSelectingText = false;
	#scrollTop = 0;
	#currentScrollTop = 0;

	#searchBoxValue = '';
	#inputHadFocus = false;
	#focusedNodeIdentifier = null;

	#host_manually_selected = false;
	#group_manually_selected = false;

	#header_pin_active = false;
	#header_anchor_li = null;
	#header_button = null;
	#header_popover = null;
	#header_popover_body = null;
	#header_outside_click = null;
	#header_peer_open = null;
	#header_reposition = null;
	#header_zlifted = [];
	#header_keydown = null;

	constructor(...args) {
		super(...args);
		this._closeDropdown = () => {};
	}

	/**
	 * Header-pin: true when the widget is configured to render in the dashboard filter bar
	 * and the filter bar exists on this page (guards kiosk / embedded contexts).
	 */
	#useHeaderPin() {
		return !!this._fields.header_pin && document.querySelector('.filter-space') !== null;
	}

	/**
	 * Header-pin: whether widget configuration may be launched from the header UI. Gated on the
	 * "Edit dashboard" control being present AND enabled - the control is always rendered but
	 * carries disabled/aria-disabled for users without edit rights on this dashboard, so those
	 * users never see the affordance. The control stays in the DOM while editing, so this also
	 * holds true in edit mode, where firing the edit event simply opens the configuration dialog.
	 */
	#headerEditAllowed() {
		const btn = document.getElementById('dashboard-edit');

		return btn !== null && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true';
	}

	/**
	 * Open this widget's configuration dialog from the header UI. Fires the stock widget edit
	 * event: in view mode CDashboardPage.widgetEdit() switches the dashboard into edit mode
	 * first, then opens the dialog - same path as the grid widget's edit button.
	 */
	#fireHeaderEdit() {
		this.#closeHeaderPopover();
		this.fire(WIDGET_EVENT_EDIT);
	}

	/**
	 * Where the CHostNavigator DOM should live for the current mode.
	 */
	#getNavigatorParent() {
		return this.#header_pin_active ? this.#header_popover_body : this._body;
	}

	/**
	 * DOM root that contains the tree for querySelector work. In grid mode this is the widget
	 * container (so .dashboard-grid-widget-contents etc. resolve); in header mode it is the popover.
	 */
	#navRoot() {
		return this.#header_pin_active ? this.#header_popover : this._container;
	}

	#buildHeaderAnchor() {
		if (this.#header_anchor_li !== null) {
			return;
		}

		const filter = document.querySelector('.filter-space');
		const btn_bar = filter?.querySelector('.filter-btn-container');

		if (btn_bar === null || btn_bar === undefined) {
			this.#header_pin_active = false;
			return;
		}

		if (filter.style.display === 'none') {
			filter.dataset.navpinRevealed = '1';
		}
		filter.style.display = '';
		filter.classList.add('has-nav-header-pins');
		if (!filter._navpin_pad) {
			const bc = document.querySelector('.header-navigation');
			filter._navpin_pad = () => {
				if (!bc || !btn_bar.isConnected) {
					return;
				}
				const gap = Math.max(0,
					Math.ceil(bc.getBoundingClientRect().right - btn_bar.getBoundingClientRect().left) + 8
				);
				btn_bar.style.paddingLeft = gap + 'px';
			};
			window.addEventListener('resize', filter._navpin_pad);
		}
		filter._navpin_pad();

		this.#header_anchor_li = document.createElement('li');
		this.#header_anchor_li.classList.add('hostnav-header-anchor', 'nav-header-pin-anchor');

		this.#header_button = document.createElement('button');
		this.#header_button.type = 'button';
		this.#header_button.classList.add('btn', 'zi-server', 'hostnav-header-btn');
		this.#header_button.textContent = this.getHeaderName();
		this.#header_button.setAttribute('aria-haspopup', 'dialog');
		this.#header_button.setAttribute('aria-expanded', 'false');

		this.#header_anchor_li.appendChild(this.#header_button);
		btn_bar.appendChild(this.#header_anchor_li);
		this.#setHeaderHint([this.getHeaderName()]);

		const pop_id = 'navhdr-pop-' + (this._fields.reference || this._widgetid || '');
		this.#header_button.setAttribute('aria-controls', pop_id);

		this.#header_popover = document.createElement('div');
		this.#header_popover.classList.add('hostnav-header-popover');
		this.#header_popover.style.display = 'none';
		this.#header_popover.id = pop_id;
		this.#header_popover.setAttribute('role', 'dialog');
		this.#header_popover.setAttribute('aria-label', this.getHeaderName());
		this.#header_popover.tabIndex = -1;
		// Attached inside .filter-btn-container (position: relative, no overflow clipping):
		// the popover is position:absolute in the same positioned ancestor as the tabs, so
		// sticky-header movement carries it natively - it stays right under the tab row with
		// no JS coordinate tracking and no detach gap while scrolling.
		btn_bar.appendChild(this.#header_popover);

		// Configure affordance: a non-scrolling header strip (widget title + gear) above the
		// scrolling tree body, so it cannot overlap the search row or scroll away with the
		// tree. Costs no header-bar space (exists only while the popover is open) and reuses
		// the stock widget-edit plumbing. Right-click on the header button is a shortcut to
		// the same dialog (advertised via the hintbox tooltip, see #setHeaderHint).
		const head = document.createElement('div');
		head.classList.add('navpin-popover-head');
		const title = document.createElement('span');
		title.classList.add('navpin-popover-title');
		title.textContent = this.getHeaderName();
		head.appendChild(title);

		// Ellipsis: the widget's standard actions menu (Copy, refresh interval; Paste/Delete in
		// edit mode) - fires the same event as the grid widget's '...' button, so the pinned
		// widget can be copied into the dashboard copy buffer without unpinning it.
		const actions = document.createElement('button');
		actions.type = 'button';
		actions.classList.add(ZBX_STYLE_BTN_ICON, ZBX_ICON_MORE, 'navpin-popover-actions');
		actions.title = t('Actions');
		actions.addEventListener('click', e => {
			e.preventDefault();
			this.fire(WIDGET_EVENT_ACTIONS, {mouse_event: e});
		});
		head.appendChild(actions);

		if (this.#headerEditAllowed()) {
			const gear = document.createElement('button');
			gear.type = 'button';
			gear.classList.add(ZBX_STYLE_BTN_ICON, ZBX_ICON_COG_FILLED, 'navpin-popover-gear');
			gear.title = t('Edit widget');
			gear.addEventListener('click', e => {
				e.preventDefault();
				this.#fireHeaderEdit();
			});
			head.appendChild(gear);

			this.#header_button.addEventListener('contextmenu', e => {
				e.preventDefault();
				this.#fireHeaderEdit();
			});
		}

		this.#header_popover.appendChild(head);

		this.#header_popover_body = document.createElement('div');
		this.#header_popover_body.classList.add('navpin-popover-body');
		this.#header_popover.appendChild(this.#header_popover_body);

		this.#header_button.addEventListener('click', (e) => {
			e.preventDefault();
			// No stopPropagation: let document-level click listeners (e.g. another widget's
			// autocomplete-dropdown outside-close) see this click. Our own outside-close is on
			// mousedown and guarded by #header_anchor_li.contains(), so it will not self-close.
			this.#toggleHeaderPopover();
		});

		// Keyboard: Zabbix hintBox's delegated document handler preventDefault()s Space/Enter on
		// any [data-hintbox=1] target, which would swallow native <button> activation. Handle
		// activation ourselves at the target and stop propagation so hintBox never sees it.
		this.#header_button.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				e.stopPropagation();
				this.#toggleHeaderPopover();
				if (this.#header_popover?.style.display !== 'none') {
					this.#focusIntoPopover();
				}
			}
			else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				e.stopPropagation();
				this.#openHeaderPopover();
				this.#focusIntoPopover();
			}
		});

		this.#header_pin_active = true;

		// Re-parent an already-rendered tree (and its rescued search row) into the fresh
		// popover immediately: on page switch-back the anchor is rebuilt here, and widgets
		// with no refresh timer (or in dashboard edit mode) get no setContents afterward to
		// do it. Runs after #header_pin_active is set so #navRoot()/#syncHeaderLabel resolve
		// against the popover.
		if (this.#host_navigator !== null) {
			const nav = this.#host_navigator.getContainer();

			if (nav.parentNode !== this.#header_popover_body) {
				const search = this._body.querySelector('.autocomplete-container');

				if (search !== null) {
					this.#header_popover_body.appendChild(search);
				}
				this.#header_popover_body.appendChild(nav);
			}

			// Recompute the header button label from the live selection: the rebuilt anchor
			// starts at the placeholder title.
			this.#syncHeaderLabel();
		}

		// DashboardLazyLoad gates _update() while the grid cell is off-screen. In header-pin mode
		// the useful surface (the header button/popover) is always on-screen even when the stub
		// isn't, so being gated would leave the popover empty. Make this instance immune to the
		// 'offscreen' reason while pinned, and drop any hold that activate() already placed. Other
		// pause reasons (e.g. section-collapse) still apply.
		if (typeof this._dllResume === 'function') {
			this._dll_offscreen_immune = true;
			// activate() ran before onActivate(), so 'offscreen' may already be held.
			this._dllResume('offscreen');
		}
	}

	/**
	 * Instance override of the DashboardLazyLoad hook: ignore the viewport-driven 'offscreen'
	 * reason while pinned to the header (see #buildHeaderAnchor). Falls through to the prototype
	 * for every other reason and whenever we're not pinned.
	 */
	_dllPause(reason) {
		if (this._dll_offscreen_immune && reason === 'offscreen') {
			return;
		}
		if (typeof CWidgetBase.prototype._dllPause === 'function') {
			CWidgetBase.prototype._dllPause.call(this, reason);
		}
	}

	#destroyHeaderAnchor() {
		this.#closeHeaderPopover();

		if (this.#header_popover !== null) {
			// Rescue the tree back into the widget body so onClearContents / next mode still find it.
			if (this.#host_navigator !== null) {
				const nav = this.#host_navigator.getContainer();
				if (nav.parentNode === this.#header_popover_body) {
					// Rescue the search row along with the tree: widgets with no refresh
					// timer get no setContents on reactivation to recreate it.
					const search = this.#header_popover_body.querySelector('.autocomplete-container');
					if (search !== null) {
						this._body.appendChild(search);
					}
					this._body.appendChild(nav);
				}
			}

			this.#header_popover.remove();
			this.#header_popover = null;
			this.#header_popover_body = null;
		}

		if (this.#header_anchor_li !== null) {
			this.#header_anchor_li.remove();
			this.#header_anchor_li = null;
			this.#header_button = null;

			// Last pinned navigator out: drop the height-relax marker; and if a navigator was
			// what un-hid .filter-space, put it back - but only when the dashboard has no
			// independent claim on it (time period referenced or edit mode active). Uses the
			// shared anchor class so it counts pins from any navigator variant.
			const filter = document.querySelector('.filter-space');
			if (filter !== null && filter.querySelector('.nav-header-pin-anchor') === null) {
				filter.classList.remove('has-nav-header-pins');
				if (filter._navpin_pad) {
					window.removeEventListener('resize', filter._navpin_pad);
					const btn_bar = filter.querySelector('.filter-btn-container');
					if (btn_bar) {
						btn_bar.style.paddingLeft = '';
					}
					filter._navpin_pad = null;
				}
				if (filter.dataset.navpinRevealed === '1') {
					const dash = window.ZABBIX?.Dashboard;
					const time_referred = typeof dash?.isReferred === 'function'
						&& dash.isReferred(CWidgetsData.DATA_TYPE_TIME_PERIOD);
					const editing = typeof dash?.isEditMode === 'function' && dash.isEditMode();
					if (!time_referred && !editing) {
						filter.style.display = 'none';
						delete filter.dataset.navpinRevealed;
					}
				}
			}
		}

		this._dll_offscreen_immune = false;
		this.#header_pin_active = false;
	}

	#positionHeaderPopover() {
		if (this.#header_button === null || this.#header_popover === null) {
			return;
		}
		// Vertical attachment is native (position:absolute, top:100% inside the button bar).
		// Horizontal: align with the anchor tab at open time, clamped so the popover does not
		// overflow the bar's right edge. Computed once per open - the popover then holds its
		// spot even when tab labels resize.
		const bar = this.#header_anchor_li?.parentElement;
		const pw = this.#header_popover.offsetWidth || 420;
		const left = Math.max(0, Math.min(this.#header_anchor_li.offsetLeft, (bar?.clientWidth ?? pw) - pw - 4));
		this.#header_popover.style.left = left + 'px';
	}

	#openHeaderPopover() {
		if (this.#header_popover === null) {
			return;
		}
		if (this.#header_popover.style.display !== 'none') {
			// Already open (e.g. grid-stub click while open) - just reposition. Do not re-dispatch
			// the peer-close event or re-register listeners.
			this.#positionHeaderPopover();
			return;
		}
		// Ask any other open pinned-navigator popover (host or item) to close first.
		document.dispatchEvent(new CustomEvent('nav-header-pin.open'));
		this.#header_popover.style.display = '';
		this.#header_button?.setAttribute('aria-expanded', 'true');
		this.#header_button.classList.add('hostnav-header-btn-open');
		this.#positionHeaderPopover();

		// Deliberately positioned ONCE (just above) and then left alone: the popover holds its
		// spot rather than chasing the button while selection labels resize or the page scrolls.
		// Only a window resize re-anchors it, so it cannot end up stranded off-viewport.
		this.#header_reposition = () => this.#positionHeaderPopover();
		window.addEventListener('resize', this.#header_reposition, true);

		// The popover inherits the stacking of every positioned, z-indexed ancestor (button bar
		// z2, sticky filter strip z100, ...). The dashboard navigation strip is sticky z100 and
		// later in the DOM, so it paints over anything capped at or below 100 - promoting only
		// the button bar is not enough. Lift the whole ancestor chain while the popover is open;
		// close restores normal layering.
		this.#header_zlifted = [];

		// Every non-static ancestor is lifted: fixed/sticky elements create stacking contexts
		// even with z-index auto (which would cap the popover at the 'auto' tier, losing to any
		// later-in-DOM positioned element such as the dashboard page tabs), and relative ones
		// become the 101 context we need.
		for (let el = this.#header_anchor_li?.parentElement; el && el !== document.body; el = el.parentElement) {
			if (window.getComputedStyle(el).position !== 'static') {
				el.classList.add('navpin-zlift');
				this.#header_zlifted.push(el);
			}
		}

		// Counter-lift the breadcrumb row. The theme overlaps .filter-space onto the
		// breadcrumb row (margin-top: -29px) and stacks the crumbs ABOVE the strip
		// (.header-navigation z 3 vs .filter-btn-container z 2; the DashboardConnector's
		// sticky-ts scheme keeps the same invariant at 102 vs 100). The strip only becomes
		// lift-eligible at all once the connector has made it position:sticky - and lifting
		// it to 990 would otherwise paint its background over the "All dashboards / ..."
		// crumbs. 991: above the lifted chain, below menus (1001) and the search dropdown
		// (1006); the crumbs sit a row above the popover, so nothing of ours is occluded.
		if (this.#header_zlifted.length > 0) {
			document.querySelector('.header-navigation')?.classList.add('navpin-zlift-crumb');
		}

		this.#header_outside_click = (e) => {
			if (this.#header_popover.contains(e.target) || this.#header_anchor_li.contains(e.target)) {
				return;
			}
			// The autocomplete dropdown is appended to <body>, not inside the popover - don't close on it.
			if (e.target.closest('[data-autocomplete-dropdown]') !== null) {
				return;
			}
			// Same for the widget actions menu opened from the popover's ellipsis button.
			if (e.target.closest('.menu-popup') !== null) {
				return;
			}
			this.#closeHeaderPopover();
		};
		// Capture phase so nothing between the target and document can stopPropagation it away
		// (e.g. another header button, jQuery UI tabs, dashboard grid handlers). The own-anchor
		// guard above already handles the "click that opened us" case, so no defer is needed.
		document.addEventListener('mousedown', this.#header_outside_click, true);

		// Close when a peer pinned navigator opens.
		this.#header_peer_open = () => this.#closeHeaderPopover();
		document.addEventListener('nav-header-pin.open', this.#header_peer_open);

		this.#header_keydown = (e) => {
			if (e.key === 'Escape') {
				this.#closeHeaderPopover();
				this.#header_button?.focus();
			}
		};
		document.addEventListener('keydown', this.#header_keydown);
	}

	#closeHeaderPopover() {
		if (this.#header_popover !== null) {
			this.#header_popover.style.display = 'none';
		}
		this.#header_button?.classList.remove('hostnav-header-btn-open');
		this.#header_button?.setAttribute('aria-expanded', 'false');

		if (this.#header_reposition !== null) {
			window.removeEventListener('resize', this.#header_reposition, true);
			for (const el of this.#header_zlifted) {
				el.classList.remove('navpin-zlift');
			}
			document.querySelector('.header-navigation')?.classList.remove('navpin-zlift-crumb');
			this.#header_zlifted = [];
			this.#header_reposition = null;
		}
		if (this.#header_outside_click !== null) {
			document.removeEventListener('mousedown', this.#header_outside_click, true);
			this.#header_outside_click = null;
		}
		if (this.#header_peer_open !== null) {
			document.removeEventListener('nav-header-pin.open', this.#header_peer_open);
			this.#header_peer_open = null;
		}
		if (this.#header_keydown !== null) {
			document.removeEventListener('keydown', this.#header_keydown);
			this.#header_keydown = null;
		}
	}

	#toggleHeaderPopover() {
		if (this.#header_popover === null) {
			return;
		}
		if (this.#header_popover.style.display === 'none') {
			this.#openHeaderPopover();
		}
		else {
			this.#closeHeaderPopover();
		}
	}

	#syncHeaderLabel() {
		if (this.#header_button === null) {
			return;
		}

		const groups_only = !!this._fields.host_groups_only;

		let host_label = null;
		if (!groups_only && this.#selected_hostid !== null && this.#selected_hostid !== '000000') {
			const host = this.#hosts.find(h => h.hostid == this.#selected_hostid);
			if (host) {
				host_label = host.name;
			}
		}

		let group_label = null;
		if (this.#selected_groupid !== null && this.#selected_groupid !== '000000') {
			const gnode = this.#navRoot()?.querySelector(
				`[data-group_id='${CSS.escape(this.#selected_groupid)}']`
			);
			if (gnode) {
				group_label = this.#groupDisplayPath(gnode);
			}
		}

		// Button text after a selection: recency wins when the user has clicked something;
		// otherwise (cookie restore / auto-select) fall back to specificity (host > group).
		// Null means no selection - button shows the widget title instead.
		let value;
		if (groups_only) {
			value = group_label;
		}
		else if (this.#last_select_kind === 'group') {
			value = group_label ?? host_label;
		}
		else {
			value = host_label ?? group_label;
		}

		const header_name = this.getHeaderName();
		this.#header_button.textContent = value ?? header_name;

		// Tooltip: widget title first, then every live channel, one per line. Full un-truncated
		// values live here.
		const tips = [header_name];
		if (group_label !== null) {
			tips.push(t('Host group') + ': ' + group_label);
		}
		if (host_label !== null) {
			tips.push(t('Host') + ': ' + host_label);
		}
		this.#setHeaderHint(tips);

		if (this.#header_pin_active) {
			// Keep the grid stub in sync too.
			this.#renderGridStub();
		}
	}

	/**
	 * Build a human-readable path for a group tree node by walking its DOM ancestry and
	 * collecting each level's rendered name. Works for any group_by attribute (host group,
	 * tag, severity) because it reads what the tree actually shows, not the raw identifier.
	 *
	 * @param {Element} node  A `.navigation-tree-node-is-group` element.
	 *
	 * @returns {string|null}
	 */
	#groupDisplayPath(node) {
		const parts = [];
		let cur = node;
		while (cur !== null && cur.classList?.contains(CNavigationTree.ZBX_STYLE_NODE)) {
			const name = cur.querySelector(
				':scope > .' + CNavigationTree.ZBX_STYLE_NODE_INFO + ' .' + CNavigationTree.ZBX_STYLE_NODE_INFO_NAME
			);
			if (name !== null) {
				parts.push(name.textContent.trim());
			}
			cur = cur.parentElement?.closest('.' + CNavigationTree.ZBX_STYLE_NODE) ?? null;
		}
		return parts.length > 0 ? parts.reverse().join(' › ') : null;
	}

	/**
	 * Attach an instant Zabbix hintbox to the header button in place of a native title
	 * (native tooltips have a browser-controlled delay). hintBox is delegated on document for
	 * [data-hintbox=1] so no extra init is needed. Set both hintboxContents (7.4.x main.js)
	 * and hintboxHtml (8.0 main.js) so the same widget code works on either core.
	 *
	 * @param {string[]} lines
	 */
	#setHeaderHint(lines) {
		if (this.#header_anchor_li === null) {
			return;
		}
		if (this.#headerEditAllowed()) {
			lines = [...lines, t('Right-click to configure')];
		}
		const esc = s => String(s).replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));
		const html = lines.map(esc).join('<br>');
		// Hintbox lives on the <li>, not the <button>: hintBox's delegated handler blur()s the
		// target on mouseleave, which would steal keyboard focus off the button.
		this.#header_anchor_li.dataset.hintbox = '1';
		this.#header_anchor_li.dataset.hintboxDelay = '0';
		this.#header_anchor_li.dataset.hintboxContents = html;
		this.#header_anchor_li.dataset.hintboxHtml = html;
	}

	/**
	 * Move keyboard focus into the open popover: prefer the autocomplete input, else the first
	 * focusable tree node, else the popover container itself (tabindex=-1) so Esc still works.
	 */
	#focusIntoPopover() {
		if (this.#header_popover === null || this.#header_popover.style.display === 'none') {
			return;
		}
		const target = this.#header_popover.querySelector(
			'input.autocomplete-input, input[type="text"], [tabindex="0"], button:not(.navpin-popover-gear)'
		) ?? this.#header_popover;
		target.focus({preventScroll: true});
	}

	#renderGridStub() {
		this._body.classList.add('hostnav-header-stub');
		this._body.innerHTML = '';

		const line = document.createElement('div');
		line.classList.add('hostnav-header-stub-line');
		line.textContent = '↗ ' + (this.#header_button?.textContent || this.getHeaderName());
		line.title = t('Pinned to dashboard header');
		this._body.appendChild(line);

		if (!this.isEditMode()) {
			line.setAttribute('role', 'button');
			line.tabIndex = 0;
			const open = e => {
				e.preventDefault();
				this.#openHeaderPopover();
				if (e.type === 'keydown') {
					this.#focusIntoPopover();
				}
			};
			line.addEventListener('click', open);
			line.addEventListener('keydown', e => {
				if (e.key === 'Enter' || e.key === ' ') {
					open(e);
				}
			});
		}
	}

	onActivate() {
		if (this.#useHeaderPin()) {
			this.#buildHeaderAnchor();
		}
		if (!this.#header_pin_active) {
			this._contents.scrollTop = this.#contents_scroll_top;
		}
	}

	onDeactivate() {
		if (!this.#header_pin_active) {
			this.#contents_scroll_top = this._contents.scrollTop;
		}
		this.#destroyHeaderAnchor();
	}

	onEdit() {
		// Entering edit mode: keep header UI live so the effect is visible; the grid stub becomes the
		// draggable/selectable handle. Nothing to change here beyond re-rendering the stub without its
		// click-to-open behavior.
		if (this.#header_pin_active) {
			this.#renderGridStub();
		}
	}

	onDestroy() {
		this.#destroyHeaderAnchor();
		this.#updateProfiles(false, [], this._widgetid);
	}

	getUpdateRequestData() {
		this.#saveFocusedNode();
		return {
			...super.getUpdateRequestData(),
			with_config: this.#host_navigator === null ? 1 : undefined
		};
	}

	setContents(response) {
		if (this._fields.update_on_filter_only) {
			const groupIdsObj = this.getFieldsReferredData().get('groupids');
			if (groupIdsObj && (groupIdsObj.value.length === 0 || groupIdsObj.value.includes('000000'))) {
				this.clearContents();
				this.setCoverMessage({
					message: t('Choose a host group value to update'),
					icon: ZBX_ICON_SEARCH_LARGE
				});
				this.#retractOnBlank();

				return;
			}
		}

		if (response.hosts.length === 0) {
			this.clearContents();
			this.setCoverMessage({
				message: t('No data found'),
				icon: ZBX_ICON_SEARCH_LARGE
			});
			this.#retractOnBlank();

			return;
		}

		this.#csrf_token = response[CSRF_TOKEN_NAME];
		this.#selection_csrf = response.selection_csrf ?? this.#selection_csrf;
		this.#hosts = response.hosts;

		if (this.#host_navigator === null) {
			this.clearContents();
			this.#host_navigator = new CHostAndGroupNavigator(response.config);
			this.#getNavigatorParent().appendChild(this.#host_navigator.getContainer());

			this.#registerListeners();
			this.#activateListeners();
		}
		else if (this.#host_navigator.getContainer().parentNode !== this.#getNavigatorParent()) {
			// Mode flipped between refreshes (e.g. header_pin toggled) - re-parent the existing tree.
			this.#getNavigatorParent().appendChild(this.#host_navigator.getContainer());
		}

		if (this.#header_pin_active) {
			this.#renderGridStub();
		}
		else {
			this._body.classList.remove('hostnav-header-stub');
		}

		if (this._fields.add_reset) {
			// The tree detects this row by the '000000' sentinel hostid; the name is
			// display-only and translatable.
			response.hosts.push({
				'hostid': '000000',
				'name': t('RESET DISPLAY'),
				'level': 0,
				'problem_count': [0, 0, 0, 0, 0, 0],
			});
		}

		this.setupScrollListener();

		this.#host_navigator.setValue({
			hosts: response.hosts,
			maintenances: response.maintenances,
			is_limit_exceeded: response.is_limit_exceeded,
			selected_hostid: this.#selected_hostid,
			group_count: response.group_count
		});

		if (this._fields.group_by?.[0]?.attribute === 0) {
			this.hideGroupNodes(new Set(response.open_groups ?? []));
			this.processNodes(response);
			this.refreshTree();
		}

		this.#setupTreeKeyboardNavigation();
		this.#makeHostsKeyboardNavigable();
		// Last-selection memory lives in the user profile (web.navigator.last.hostid /
		// web.navigator.last.hostgroupid - global per user, shared across dashboards and with
		// the core variant) and arrives as response.last_selection. With no_select_first_entry
		// on, nothing may be pre-selected on load - ignore the stored values entirely so
		// #selected_hostid/#selected_groupid stay null and the header-pin button shows the
		// widget title until the user clicks. The post-click sticky path uses
		// #host_manually_selected / #group_manually_selected and does not depend on the stored
		// selection. A stored id is applied only when it exists in this widget's current scope,
		// so navigators with unrelated filters are unaffected.

		const last_selection = this._fields.no_select_first_entry ? null : response.last_selection;

		if (last_selection) {
			const last_hostid = last_selection.hostid ?? '';
			const last_groupid = last_selection.hostgroupid ?? '';

			// Change-driven mirroring: apply the profile only when its value changed since this
			// widget instance last saw it - i.e. the user acted more recently on another
			// dashboard. An unchanged profile never overrides local state, so a click or
			// deselect here is not resurrected by its own page's refreshes; a newer action
			// elsewhere always flows in, including into widgets the user interacted with.
			//
			// The profile keys are
			// global per user, so a hostid stored by a host-rendering navigator leaks into
			// host_groups_only boards. There hosts are never RENDERED, but response.hosts is
			// still populated (the group tree is built from it), so the presence check below
			// would pass against invisible data and broadcast a host the user cannot see,
			// re-click, or retract - downstream ds.override_hostid consumers then intersect to
			// an empty set (blank click-to-plot graphs). In groups-only mode the widget stays
			// fully silent on the host channels: no profile apply, no _hostid/_hostids
			// broadcast (not even the '000000' clear sentinel), no profile write (see
			// hostSelect and #broadcast). Group-channel memory is unaffected.
			if (!this._fields.host_groups_only && last_hostid !== this.#last_seen_profile_hostid) {
				this.#last_seen_profile_hostid = last_hostid;
				this.#host_manually_selected = false;
				this.#refInHosts = false;

				let applied = false;

				if (last_hostid !== '') {
					for (let i = 0; i < response.hosts.length; i++) {
						if (response.hosts[i]['hostid'] == last_hostid) {
							this.#refInHosts = true;
							this.#selected_hostid = last_hostid;
							applied = true;
							break;
						}
					}
				}

				if (applied) {
					// Paint without firing select events (selectItem would mark the selection
					// manual and re-write the profile).
					this.#navRoot()?.querySelectorAll('.' + CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED)
						.forEach(el => el.classList.remove(CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED));
					this.#navRoot()?.querySelector(
						`.${CNavigationTree.ZBX_STYLE_NODE_IS_ITEM}[data-id="${CSS.escape(String(last_hostid))}"]`
					)?.classList.add(CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED);
					this.#broadcast();
				}
				else if (this.#selected_hostid !== null && this.#selected_hostid !== '000000') {
					// Cleared elsewhere (or moved out of this widget's scope): drop the local
					// selection and widen listeners via the sentinel.
					this.#selected_hostid = null;
					this.#navRoot()?.querySelectorAll('.' + CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED)
						.forEach(el => el.classList.remove(CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED));
					this.#last_broadcast_hostid = '000000';
					this.broadcast({
						[CWidgetsData.DATA_TYPE_HOST_ID]: ['000000'],
						[CWidgetsData.DATA_TYPE_HOST_IDS]: ['000000']
					});
				}
			}

			// Group channel: same mirroring rules.
			if (last_groupid !== this.#last_seen_profile_groupid) {
				this.#last_seen_profile_groupid = last_groupid;
				this.#group_manually_selected = false;

				if (last_groupid !== '' && this.all_group_ids?.includes(last_groupid)) {
					// The highlight + broadcast happen via selectAndHighlightNodes() below.
					this.#selected_groupid = last_groupid;
				}
				else if (this.#selected_groupid !== null && this.#selected_groupid !== '000000') {
					this.#selected_groupid = null;
					this.#navRoot()?.querySelectorAll('.nav-selected')
						.forEach(el => el.classList.remove('nav-selected'));
					this.#last_broadcast_groupid = '000000';
					this.broadcast({
						[CWidgetsData.DATA_TYPE_HOST_GROUP_ID]: ['000000'],
						[CWidgetsData.DATA_TYPE_HOST_GROUP_IDS]: ['000000']
					});
				}
			}
		}

		// Search box is available in every configuration: it searches host groups whenever
		// grouping nodes exist, and hosts in every mode except host_groups_only (which renders
		// no host rows).
		this.initAutocomplete();

		if (this.#inputHadFocus && this.autocompleteInput) {
			requestAnimationFrame(() => {
				this.autocompleteInput.focus();
				const length = this.autocompleteInput.value.length;
				this.autocompleteInput.setSelectionRange(length, length);
			});
		}

		if (!this._fields.no_select_first_entry) {
			if (this.isReferred() &&
				(
					(this.isFieldsReferredDataUpdated() || !this.hasEverUpdated()) ||
					(this.hasEverUpdated() && !this.#host_manually_selected && this.#selected_hostid === null)
				)
			) {
				if (!this.#refInHosts) {
					this.#selected_hostid = this.#getDefaultSelectable();
				}

				// Race fix: this block used to only assign the default host. Painting and
				// broadcasting were left to onReferredUpdate(), whose '#selected_hostid !== null'
				// guard then suppressed them - so when listeners were already registered during
				// the first update (no lazyload sequencing), the autoselect never became visible
				// and nothing was broadcast. selectItem() paints the node and fires
				// EVENT_HOST_SELECT (broadcast + cookie), and is idempotent, so whichever path
				// runs first completes the job.
				if (!this._fields.host_groups_only
						&& this.#selected_hostid !== null && this.#selected_hostid !== '000000') {
					this.#programmatic_select = true;
					this.#host_navigator.selectItem(this.#selected_hostid);
				}
			}

			if (this.#selected_groupid !== null) {
				if (this._fields.group_by?.[0]?.attribute === 0) {
					// Refresh path keeps the persisted open set; the bare collapse-all
					// default is for user group clicks only.
					this.hideGroupNodes(new Set(response.open_groups ?? []));
					this.selectAndHighlightNodes();
				}
			}

			if (!this._fields.host_groups_only && this.#host_manually_selected) {
				this.#programmatic_select = true;
				this.#host_navigator.selectItem(this.#selected_hostid);
			}
		}
		else {
			if (this.hasEverUpdated()) {
				if (this.#group_manually_selected && this.#selected_groupid !== null) {
					if (this._fields.group_by?.[0]?.attribute === 0) {
						this.hideGroupNodes(new Set(response.open_groups ?? []));
						this.selectAndHighlightNodes();
					}
				}

				if (!this._fields.host_groups_only && this.#host_manually_selected) {
					this.#programmatic_select = true;
					this.#host_navigator.selectItem(this.#selected_hostid);
				}
			}
		}

		this.#syncHeaderLabel();
		this.#restoreFocusedNode();
		// Reveal before scrolling: a restored host hidden in a collapsed branch has no
		// usable geometry, so the scroll would be a no-op without the expansion pass.
		this.refreshTree();
		this.scrollToSelection();

		const autocompleteInput = this.#navRoot().querySelector('.autocomplete-input');
		const widgetContents = this.#header_pin_active
			? this.#header_popover
			: this._container.querySelector('.dashboard-grid-widget-contents');

		if (autocompleteInput !== null) {
			autocompleteInput.addEventListener('mousedown', () => {
				this.#isSelectingText = true;
				this.#scrollTop = widgetContents.scrollTop;
			});

			this.detachScrollListeners();
			this.boundMouseUp = this.handleMouseUpHnav.bind(this);
			this.attachScrollListeners();

			// widgetContents persists across refreshes: remove the previous guard or one handler
			// stacks per setContents, each writing scrollTop per scroll tick.
			if (this._scrollGuardHandler) {
				this._scrollGuardTarget?.removeEventListener('scroll', this._scrollGuardHandler);
			}
			this._scrollGuardHandler = () => {
				if (this.#isSelectingText) {
					widgetContents.scrollTop = this.#scrollTop;
				}
			};
			this._scrollGuardTarget = widgetContents;
			widgetContents.addEventListener('scroll', this._scrollGuardHandler);
		}
	}

	attachScrollListeners() {
		document.addEventListener('mouseup', this.boundMouseUp);
	}

	detachScrollListeners() {
		document.removeEventListener('mouseup', this.boundMouseUp);
	}

	handleMouseUpHnav() {
		if (this.#isSelectingText) {
			this.#isSelectingText = false;
			document.body.style.userSelect = '';
		}
	}

	findGroupId(data, searchString) {
		for (let item of data) {
			for (let group of item.hostgroups ?? []) {
				if (group.name === searchString) {
					return group.groupid;
				}
			}

			for (let group of item.extra_groups ?? []) {
				if (group.name === searchString) {
					return group.groupid;
				}
			}
		}
		return null;
	}

	/**
	 * Persist the user's last navigator selection in the user profile (see
	 * actions/SelectionStore.php). Global per user and shared across dashboards, so the last
	 * clicked host / host group carries from page to page. The '000000' deselect sentinel (and
	 * null) is stored as an empty value, which clears that key only - a group deselect leaves
	 * the remembered host untouched. Fire-and-forget.
	 *
	 * @param {string}      key   'hostid' or 'hostgroupid'.
	 * @param {string|null} value
	 */
	#storeLastSelection(key, value) {
		const curl = new Curl('zabbix.php');

		curl.setArgument('action', 'widget.hostandgrpnavigatorrme.selection');

		fetch(curl.getUrl(), {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			keepalive: true,
			body: JSON.stringify({
				[key]: (value === null || value === '000000') ? '' : String(value),
				[CSRF_TOKEN_NAME]: this.#selection_csrf ?? this.#csrf_token
			})
		}).catch(() => {});
	}

	// NOTE: the broadcast helpers deliberately do NOT persist to the profile. They also run on
	// passive paths (profile restore / every refresh via selectAndHighlightNodes), and a passive
	// re-broadcast must never re-assert a value into the profile that another dashboard just
	// cleared. Persistence happens only at the user-interaction sites (hostSelect listener,
	// markSelected).
	#broadcast() {
		// Groups-only boards never drive the host channels - single-point guard backing the
		// mirror-block skip (see the provenance comment there).
		if (this._fields.host_groups_only) {
			return;
		}

		if (this.#selected_hostid) {
			if (this.#selected_hostid === this.#last_broadcast_hostid) {
				return;
			}
			this.#last_broadcast_hostid = this.#selected_hostid;

			this.broadcast({
				[CWidgetsData.DATA_TYPE_HOST_ID]: [this.#selected_hostid],
				[CWidgetsData.DATA_TYPE_HOST_IDS]: [this.#selected_hostid]
			});
		}
	}

	/**
	 * Blank path (no data / upstream filter cleared): dashboard broadcasts are latched, so going
	 * blank without retracting would leave the last selection live downstream. Send the '000000'
	 * clear sentinel once per channel that held a real selection. Passive path - no profile write.
	 */
	#retractOnBlank() {
		if (this.#selected_hostid !== null && this.#selected_hostid !== '000000') {
			this.#selected_hostid = '000000';
			this.#broadcast();
		}
		if (this.#selected_groupid !== null && this.#selected_groupid !== '000000') {
			this.#selected_groupid = '000000';
			this.#broadcastGroup();
		}
		this.#syncHeaderLabel();
	}

	#broadcastGroup() {
		if (this.#selected_groupid) {
			if (this.#selected_groupid === this.#last_broadcast_groupid) {
				return;
			}
			this.#last_broadcast_groupid = this.#selected_groupid;

			this.broadcast({
				[CWidgetsData.DATA_TYPE_HOST_GROUP_ID]: [this.#selected_groupid],
				[CWidgetsData.DATA_TYPE_HOST_GROUP_IDS]: [this.#selected_groupid]
			});
		}
	}

	#getDefaultSelectable() {
		const selected_element =
			this.#getNavigatorParent().querySelector(`.${CNavigationTree.ZBX_STYLE_NODE_IS_ITEM}`);

		return selected_element !== null ? selected_element.dataset.id : null;
	}

	onReferredUpdate() {
		if (this.#host_navigator === null || this.#selected_hostid !== null) {
			return;
		}

		this.#selected_hostid = this.#getDefaultSelectable();

		if (this.#selected_hostid !== null) {
			this.#programmatic_select = true;
			this.#host_navigator.selectItem(this.#selected_hostid);
		}
	}

	#saveFocusedNode() {
		const focused = document.activeElement;
		if (!focused || !this.#navRoot().contains(focused)) return;

		const nameSpan = focused.closest('.navigation-tree-node-info-name');
		if (!nameSpan) return;

		// Use the group identifier as a stable key across refreshes
		const groupNode = nameSpan.closest('[data-group_identifier]');
		if (groupNode) {
			this.#focusedNodeIdentifier = groupNode.getAttribute('data-group_identifier');
		}
	}

	#restoreFocusedNode() {
		if (!this.#focusedNodeIdentifier) return;

		const node = this.#navRoot().querySelector(
			`[data-group_identifier='${CSS.escape(this.#focusedNodeIdentifier)}']`
		);

		if (node) {
			const nameSpan = node.querySelector('.navigation-tree-node-info-name');
			if (nameSpan) {
				requestAnimationFrame(() => nameSpan.focus());
			}
		}
	}

	/**
	 * Make host rows keyboard-reachable in every grouping mode: each host node's name span
	 * becomes focusable (joining the ArrowUp/Down walker, which collects all
	 * [tabindex="0"] name spans) and Enter/Space selects it - the same path as clicking the
	 * row (highlight + broadcast + profile memory). Group spans get their equivalent in
	 * processNodes(), which only runs when grouping by host group.
	 */
	#makeHostsKeyboardNavigable() {
		const spans = this.#navRoot()?.querySelectorAll(
			'.' + CNavigationTree.ZBX_STYLE_NODE_IS_ITEM + ' .navigation-tree-node-info-name'
		) ?? [];

		for (const nameSpan of spans) {
			if (nameSpan.getAttribute('tabindex') === '0') {
				continue;
			}

			nameSpan.setAttribute('tabindex', '0');
			nameSpan.setAttribute('role', 'button');

			nameSpan.addEventListener('keydown', (event) => {
				if (event.key !== 'Enter' && event.key !== ' ') {
					return;
				}

				event.preventDefault();
				event.stopPropagation();

				const item = nameSpan.closest('.' + CNavigationTree.ZBX_STYLE_NODE_IS_ITEM);

				if (item?.dataset.id) {
					this.#host_navigator.selectItem(item.dataset.id);
					this.scrollToSelection();
				}
			});
		}
	}

	#setupTreeKeyboardNavigation() {
		const container = this.#navRoot().querySelector('.host-navigator');
		if (!container) return;

		if (this._treeKeydownHandler) {
			container.removeEventListener('keydown', this._treeKeydownHandler);
		}

		this._treeKeydownHandler = (event) => {
			const currentSpan = event.target.closest('.navigation-tree-node-info-name');
			if (!currentSpan) return;

			const allSpans = Array.from(
				container.querySelectorAll('.navigation-tree-node-info-name[tabindex="0"]')
			).filter(s => s.offsetParent !== null);

			const currentIndex = allSpans.indexOf(currentSpan);

			switch (event.key) {
				case 'ArrowDown': {
					event.preventDefault();
					const next = allSpans[currentIndex + 1];
					if (next) next.focus();
					break;
				}
				case 'ArrowUp': {
					event.preventDefault();
					const prev = allSpans[currentIndex - 1];
					if (prev) prev.focus();
					break;
				}
				case 'Home': {
					event.preventDefault();
					if (allSpans.length > 0) allSpans[0].focus();
					break;
				}
				case 'End': {
					event.preventDefault();
					if (allSpans.length > 0) allSpans[allSpans.length - 1].focus();
					break;
				}
				case 'ArrowRight': {
					event.preventDefault();
					const groupNode = currentSpan.closest('.navigation-tree-node-is-group');
					if (groupNode && !groupNode.classList.contains('navigation-tree-node-is-open')) {
						const arrow = groupNode.querySelector('.navigation-tree-node-info-arrow span');
						if (arrow) arrow.click();
					}
					break;
				}
				case 'ArrowLeft': {
					event.preventDefault();
					const groupNode = currentSpan.closest('.navigation-tree-node-is-group');
					if (groupNode && groupNode.classList.contains('navigation-tree-node-is-open')) {
						const arrow = groupNode.querySelector('.navigation-tree-node-info-arrow span');
						if (arrow) arrow.click();
					}
					else {
						const parentChildren = currentSpan.closest('.navigation-tree-node-children');
						if (parentChildren) {
							const parentSpan = parentChildren.parentElement
								?.querySelector(':scope > .navigation-tree-node-info .navigation-tree-node-info-name');
							if (parentSpan) parentSpan.focus();
						}
					}
					break;
				}
			}
		};

		container.addEventListener('keydown', this._treeKeydownHandler);
	}

	#registerListeners() {
		this.#listeners = {
			hostSelect: ({detail}) => {
				this.#selected_hostid = detail.hostid;
				this.#broadcast();

				if (this.#programmatic_select) {
					// Programmatic re-assert (autoselect, profile apply, refresh re-select):
					// broadcast only. Never mark the selection manual and never write the shared
					// profile memory - load-time writes from every open page stomp the user's
					// real last click and can race CProfile into duplicate rows.
					this.#programmatic_select = false;
				}
				else if (!this._fields.host_groups_only) {
					// (groups-only: unreachable today - no host rows render - but the mode must
					// never write web.navigator.last.hostid; see the mirror-block provenance.)
					this.#host_manually_selected = true;
					this.#last_select_kind = 'host';
					// Keep last-seen in sync with our own write so this page's refreshes do not
					// treat it as a foreign change.
					this.#last_seen_profile_hostid = (this.#selected_hostid === '000000' || this.#selected_hostid === null)
						? '' : String(this.#selected_hostid);
					this.#storeLastSelection('hostid', this.#selected_hostid);
				}
				// Header-pin: intentionally do NOT auto-close the popover on select - users often
				// cycle through several hosts and watch consumer widgets react. Close is explicit
				// (button toggle, outside click, or Esc).
				this.#syncHeaderLabel();
			},

			groupToggle: ({detail}) => {
				if (this._widgetid) {
					this.#updateProfiles(detail.is_open, detail.group_identifier, this._widgetid);
				}
			}
		};
	}

	#activateListeners() {
		// Module-own constants: the stock host-navigator module's class is not guaranteed
		// to be loaded, and these events are dispatched by this module's own tree class.
		this.#host_navigator.getContainer().addEventListener(CHostAndGroupNavigator.EVENT_HOST_SELECT,
			this.#listeners.hostSelect
		);
		this.#host_navigator.getContainer().addEventListener(CHostAndGroupNavigator.EVENT_GROUP_TOGGLE,
			this.#listeners.groupToggle
		);
	}

	/**
	 * Update expanded and collapsed group state in user profile.
	 *
	 * @param {boolean} is_open          Indicator whether the group is open or closed.
	 * @param {array}   group_identifier Group path identifier.
	 * @param {string}  widgetid         Widget ID.
	 */
	#updateProfiles(is_open, group_identifier, widgetid) {
		const curl = new Curl('zabbix.php');

		curl.setArgument('action', 'widget.navigation.tree.toggle');

		fetch(curl.getUrl(), {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify({is_open, group_identifier, widgetid, [CSRF_TOKEN_NAME]: this.#csrf_token})
		})
			.then((response) => response.json())
			.then((response) => {
				if ('error' in response) {
					throw {error: response.error};
				}

				return response;
			})
			.catch((exception) => {
				let title;
				let messages = [];

				if (typeof exception === 'object' && 'error' in exception) {
					title = exception.error.title;
					messages = exception.error.messages;
				}
				else {
					title = t('Unexpected server error.');
				}

				this._updateMessages(messages, title);
			});
	}

	hasPadding() {
		return false;
	}

	onResize() {
		if (this._closeDropdown) {
			this._closeDropdown();
		}
	}

	hideGroupNodes(open_groups = new Set()) {
		if (this._fields.host_groups_only) {
			const inodes = this.#navRoot().querySelectorAll('.navigation-tree-node-is-item');
			inodes.forEach(inode => {
				inode.remove();
			});
		}

		// The rebuilt tree carries first-load open state only; the response's open_groups
		// is the fresh profile truth. Enforce it both ways - open persisted groups, close
		// the rest - then refreshTree() re-opens the selection's ancestors on top.
		const nodes = this.#navRoot().querySelectorAll('[data-group_identifier]');
		nodes.forEach(node => {
			node.classList.toggle('navigation-tree-node-is-open',
				open_groups.has(node.dataset.group_identifier));
		});
	}

	/**
	 * Open every collapsed group ancestor of the currently selected tree node so a selection
	 * made from the search box (possibly deep in a collapsed branch) becomes visible.
	 */
	openAncestorsOfSelection() {
		const node = this.#navRoot()?.querySelector('.' + CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED);
		let cur = node?.closest('.navigation-tree-node') ?? null;

		while (cur !== null) {
			if (cur.classList.contains('navigation-tree-node-is-group')
					&& !cur.classList.contains('navigation-tree-node-is-open')) {
				cur.classList.add('navigation-tree-node-is-open');
				const arrow = cur.querySelector(':scope > .navigation-tree-node-info .navigation-tree-node-info-arrow span');
				if (arrow) {
					arrow.classList.add('arrow-down');
					arrow.classList.remove('arrow-right');
				}
			}
			cur = cur.parentElement?.closest('.navigation-tree-node') ?? null;
		}
	}

	initAutocomplete() {
		const self = this;
		const $container = $(self.#navRoot());
		const $hostNavigator = $container.find('.host-navigator');
		const $widgetContents = self.#header_pin_active
			? $hostNavigator
			: $(self._container).find('.dashboard-grid-widget-body');

		const $oldContainer = $container.find('.autocomplete-container');
		if ($oldContainer.length > 0) {
			$oldContainer.remove();
		}

		if (self.autocompleteDropdown && self.autocompleteDropdown.parentNode) {
			self.autocompleteDropdown.remove();
		}

		const extractGroupIdentifiers = () => {
			const groupIdentifiers = new Set();
			$('[data-group_identifier]', $hostNavigator).each(function () {
				const groupId = $(this).attr('data-group_id');
				if (groupId) {
					const identifier = JSON.parse($(this).attr('data-group_identifier')).join('/');
					groupIdentifiers.add(identifier);
				}
			});
			return Array.from(groupIdentifiers);
		};

		const groupIdentifiers = extractGroupIdentifiers();

		// Hosts are searchable in every mode except host_groups_only (no host rows rendered
		// there). '000000' is the synthetic RESET DISPLAY row.
		const hostEntries = self._fields.host_groups_only
			? []
			: (self.#hosts ?? []).filter(h => String(h.hostid) !== '000000')
				.map(h => ({hostid: String(h.hostid), name: h.name}));

		const placeholder = hostEntries.length === 0
			? t('Search for a host group...')
			: (groupIdentifiers.length > 0 ? t('Search for a host or group...') : t('Search for a host...'));

		// Built via DOM APIs: #searchBoxValue carries user/DB text (host and group names arrive
		// through dropdown picks) - never interpolate it into an HTML string.
		const $inputBox = $('<input>')
			.attr({type: 'text', placeholder})
			.addClass('autocomplete-input')
			.val(self.#searchBoxValue);

		$inputBox.attr({
			'autocomplete': 'off',
			'role': 'combobox',
			'aria-autocomplete': 'list',
			'aria-expanded': 'false',
			'aria-controls': 'autocomplete-dropdown-' + self._widgetid
		});

		const $dropdownArrow = $('<div class="zi-chevron-down modified-chevron"></div>');
		$dropdownArrow.attr({
			'role': 'button',
			'tabindex': '0',
			'aria-label': t('Toggle dropdown')
		});

		const $dropdown = $('<div class="autocomplete-dropdown"></div>');
		$dropdown.attr({
			'data-autocomplete-dropdown': 'true',
			'role': 'listbox',
			'id': 'autocomplete-dropdown-' + self._widgetid,
			'tabindex': '-1'
		});

		const $autocompleteContainer = $('<div class="autocomplete-container"></div>').append($inputBox).append($dropdownArrow);
		$autocompleteContainer.attr('data-autocomplete-widget-' + self._widgetid, 'true');
		$widgetContents.before($autocompleteContainer);

		let currentIndex = -1;

		const positionDropdown = () => {
			if (!document.body.contains($autocompleteContainer[0])) {
				return;
			}

			const containerOffset = $autocompleteContainer.offset();
			const containerWidth = $autocompleteContainer.outerWidth();

			$dropdown.css({
				'position': 'fixed',
				'top': containerOffset.top + $autocompleteContainer.outerHeight() + 'px',
				'left': containerOffset.left + 'px',
				'width': (containerWidth - 40) + 'px'
			});
		};

		const getFirstVisibleItem = () => {
			const allItems = $dropdown.find('.autocomplete-item');
			return allItems.length > 0 ? allItems[0] : null;
		};

		const focusItem = (index, scroll = true) => {
			const allItems = $dropdown.find('.autocomplete-item');
			if (allItems.length === 0) return;

			allItems.removeClass('focused');

			if (index >= 0 && index < allItems.length) {
				const itemToFocus = $(allItems[index]);
				currentIndex = index;
				itemToFocus.addClass('focused');

				// Scroll only for keyboard navigation. Scrolling on hover causes a cascade:
				// revealing the hovered item puts the next one under the cursor, which scrolls
				// again, auto-scrolling the list.
				if (scroll) {
					itemToFocus[0].scrollIntoView({ block: 'nearest' });
				}
			}
		};

		const closeDropdown = () => {
			$dropdown.hide();
			$inputBox.attr('aria-expanded', 'false');
			$dropdownArrow.removeClass('open');
			currentIndex = -1;
			$dropdown.find('.autocomplete-item').removeClass('focused');
			cleanupRepositionHandlers();
			cleanupOutsideClickHandler();

			setTimeout(() => {
				self._resumeUpdating();
			}, 10);
		};

		this._closeDropdown = closeDropdown;

		const rafPlace = () => {
			if (self._autocompleteRafId) {
				cancelAnimationFrame(self._autocompleteRafId);
			}
			self._autocompleteRafId = requestAnimationFrame(() => {
				if (self._isDragging()) {
					closeDropdown();
					return;
				}
				positionDropdown();
				self._autocompleteRafId = null;
			});
		};

		const setupRepositionHandlers = () => {
			if (self._autocompleteRepositionHandler) {
				window.removeEventListener('scroll', self._autocompleteRepositionHandler, true);
				window.removeEventListener('resize', self._autocompleteRepositionHandler, true);
				self._autocompleteRepositionHandler = null;
			}

			self._autocompleteRepositionHandler = () => {
				rafPlace();
			};

			window.addEventListener('scroll', self._autocompleteRepositionHandler, true);
			window.addEventListener('resize', self._autocompleteRepositionHandler, true);
		};

		const cleanupRepositionHandlers = () => {
			if (self._autocompleteRepositionHandler) {
				window.removeEventListener('scroll', self._autocompleteRepositionHandler, true);
				window.removeEventListener('resize', self._autocompleteRepositionHandler, true);
				self._autocompleteRepositionHandler = null;
			}

			if (self._autocompleteRafId) {
				cancelAnimationFrame(self._autocompleteRafId);
				self._autocompleteRafId = null;
			}
		};

		const setupOutsideClickHandler = () => {
			if (self._autocompleteOutsideClickHandler) {
				document.removeEventListener('click', self._autocompleteOutsideClickHandler);
				self._autocompleteOutsideClickHandler = null;
			}

			self._autocompleteOutsideClickHandler = (e) => {
				let element = e.target;
				let isOurDropdown = false;

				while (element && element !== document) {
					if (element.hasAttribute && (element.hasAttribute('data-autocomplete-widget-' + self._widgetid) ||
							element.hasAttribute('data-autocomplete-dropdown'))) {
						isOurDropdown = true;
						break;
					}
					element = element.parentElement;
				}

				if (!isOurDropdown) {
					closeDropdown();
				}
			};

			setTimeout(() => {
				document.addEventListener('click', self._autocompleteOutsideClickHandler);
			}, 10);
		};

		const cleanupOutsideClickHandler = () => {
			if (self._autocompleteOutsideClickHandler) {
				document.removeEventListener('click', self._autocompleteOutsideClickHandler);
				self._autocompleteOutsideClickHandler = null;
			}
		};

		// Disconnect the previous observer (itemnavigator twin has the same guard) - one live
		// observer otherwise accumulates per refresh.
		if (self._autocompleteDragObserver) {
			self._autocompleteDragObserver.disconnect();
		}

		const dragObserver = new MutationObserver((mutations) => {
			mutations.forEach((mutation) => {
				if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
					if (self._isDragging() && $dropdown.is(':visible')) {
						closeDropdown();
					}
				}
			});
		});

		dragObserver.observe(this._target, {
			attributes: true,
			attributeFilter: ['class']
		});

		self._autocompleteDragObserver = dragObserver;

		const openDropdown = (skipFocus = false) => {
			self._pauseUpdating();

			if (!document.body.contains($dropdown[0])) {
				document.body.appendChild($dropdown[0]);
			}

			setupRepositionHandlers();

			requestAnimationFrame(() => {
				positionDropdown();
				$dropdown.show();
				$inputBox.attr('aria-expanded', 'true');
				$dropdownArrow.addClass('open');
				setupOutsideClickHandler();

				if (!skipFocus) {
					const firstVisible = getFirstVisibleItem();
					if (firstVisible) {
						const idx = $(firstVisible).data('index');
						focusItem(idx);
					}
					$dropdown.focus();
				}
			});
		};

		function processSelectedNode(groupNode, fromAutocomplete = false) {
			if (groupNode.length > 0) {
				self.#selected_groupid = groupNode.attr('data-group_id');
				if (self.#selected_groupid === undefined) {
					self.#selected_groupid = '000000';
				}
				self.hideGroupNodes();
				const $infoDiv = groupNode.find('.navigation-tree-node-info').first()[0];

				if (self.#selected_groupid !== '000000') {
					// Deliberate deviation from the patched core twin: a
					// search-box pick is SELECT-ONLY. markSelected() is a toggle, and the
					// standing selection is often invisible (profile memory re-applies it on
					// load), so routing an already-selected pick through the toggle read as a
					// phantom deselect + '000000' sentinel. No-op rather than re-broadcast:
					// listeners already hold exactly this state. Tree clicks keep full toggle
					// semantics.
					if (!(fromAutocomplete && $infoDiv?.classList.contains('nav-selected'))) {
						self.markSelected($infoDiv);
					}
				}

				self.refreshTree();
				self.scrollToSelection();

				if (fromAutocomplete && self.autocompleteInput) {
					requestAnimationFrame(() => {
						self.autocompleteInput.focus();
						const length = self.autocompleteInput.value.length;
						self.autocompleteInput.setSelectionRange(length, length);
					});
				}
			}
		}

		// Populate dropdown with items.
		// Default is the FULL list: the chevron is the "browse everything" affordance. Filtering
		// by the input here would trap the user on their last selection (which is written back
		// into the box on pick). Callers that want a filtered list pass filterTerm explicitly.
		const populateDropdown = (filterTerm = '') => {
			$dropdown.empty();
			// Escape regex metacharacters from the typed text; only '*' is a wildcard here.
			const searchRegex = filterTerm
				? new RegExp(filterTerm.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'))
				: null;

			let displayIndex = 0;

			const loadingGuard = () => {
				if (document.querySelector('.is-loading') !== null) {
					$dropdown.addClass('waiting');
					setTimeout(() => $dropdown.removeClass('waiting'), 500);
					self.showTooltip(
						$dropdown[0],
						t('Previous request has not finished. Please wait...') + '\n'
							+ t('A previous request is complete when all widgets stop showing the CSS spinner.') + '\n'
							+ t('You can continue to expand levels of the tree by clicking the triangle key.')
					);
					return true;
				}
				return false;
			};

			const matchingGroups = groupIdentifiers.filter(g => !searchRegex || searchRegex.test(g.toLowerCase()));
			const matchingHosts = hostEntries.filter(h => !searchRegex || searchRegex.test(h.name.toLowerCase()));
			const both = matchingGroups.length > 0 && matchingHosts.length > 0;

			if (both) {
				$dropdown.append($('<div class="autocomplete-section"></div>').text(t('Host groups')));
			}

			matchingGroups.forEach((group) => {
				const $item = $('<div class="autocomplete-item"></div>').text(group);
				$item.attr({
					'role': 'option',
					'data-index': displayIndex,
					'data-text': group.toLowerCase()
				});

				$item.on('click', function(e) {
					if (loadingGuard()) {
						return;
					}

					e.stopPropagation();
					self.#searchBoxValue = group;
					$inputBox.val(group);
					closeDropdown();
					const $groupNode = $hostNavigator.find(`[data-group_identifier='["${group.split('/').join('","')}"]']`);
					processSelectedNode($groupNode, true);
				});

				$item.on('mouseenter', function() {
					focusItem($(this).data('index'), false);
				});

				$dropdown.append($item);
				displayIndex++;
			});

			if (both) {
				$dropdown.append($('<div class="autocomplete-section"></div>').text(t('Hosts')));
			}

			matchingHosts.forEach((host) => {
				const $item = $('<div class="autocomplete-item"></div>').text(host.name);
				$item.attr({
					'role': 'option',
					'data-index': displayIndex,
					'data-text': host.name.toLowerCase()
				});

				$item.on('click', function(e) {
					if (loadingGuard()) {
						return;
					}

					e.stopPropagation();
					self.#searchBoxValue = host.name;
					$inputBox.val(host.name);
					closeDropdown();
					// Same path as clicking the host row in the tree: paints the node, fires
					// EVENT_HOST_SELECT (broadcast + profile memory). Then make it visible and
					// land keyboard focus on the selected host row.
					self.#host_navigator.selectItem(host.hostid);
					self.openAncestorsOfSelection();
					self.scrollToSelection();
					requestAnimationFrame(() => {
						self.#navRoot()?.querySelector(
							'.' + CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED + ' .navigation-tree-node-info-name'
						)?.focus();
					});
				});

				$item.on('mouseenter', function() {
					focusItem($(this).data('index'), false);
				});

				$dropdown.append($item);
				displayIndex++;
			});
		};

		// Search input focus tracking
		$inputBox.on('focus', function() {
			self.#inputHadFocus = true;
		});

		$inputBox.on('blur', function() {
			self.#inputHadFocus = false;
		});

		// Search input handlers
		$inputBox.on('input', function() {
			const val = $(this).val();
			self.#searchBoxValue = val;
			const valLower = val.toLowerCase();

			if (val === '') {
				closeDropdown();
				return;
			}

			populateDropdown(valLower);

			if ($dropdown.children().length > 0) {
				if (valLower.length > 0) {
					openDropdown(true);
				}
				else {
					openDropdown();
				}
			}
			else {
				closeDropdown();
			}
		});

		// Search input keyboard navigation
		$inputBox.on('keydown', function(e) {
			const allItems = $dropdown.find('.autocomplete-item');

			switch (e.key) {
				case 'ArrowDown':
					e.preventDefault();
					if ($dropdown.is(':visible')) {
						if (currentIndex < 0 && allItems.length > 0) {
							focusItem(0);
						}
						$dropdown.focus();
					}
					else {
						// Keyboard from inside the search box -> treat as "continue the search":
						// (re)build the list filtered by the current input, then open.
						populateDropdown($(this).val().toLowerCase());
						openDropdown();
					}
					break;
				case 'ArrowUp':
					e.preventDefault();
					if ($dropdown.is(':visible')) {
						if (allItems.length > 0) {
							focusItem(allItems.length - 1);
						}
						$dropdown.focus();
					}
					else {
						populateDropdown($(this).val().toLowerCase());
						openDropdown();
					}
					break;
				case 'Escape':
					e.preventDefault();
					closeDropdown();
					$inputBox.val('');
					self.#searchBoxValue = '';
					populateDropdown();
					break;
				case 'Enter':
					e.preventDefault();
					// Prefer the highlighted row (keyboard or hover cursor); first row otherwise.
					if (currentIndex >= 0 && currentIndex < allItems.length) {
						$(allItems[currentIndex]).click();
					}
					else {
						const firstVisible = getFirstVisibleItem();
						if (firstVisible) {
							$(firstVisible).click();
						}
					}
					break;
			}
		});

		// Dropdown arrow click handler
		$dropdownArrow.on('click', function(e) {
			e.stopPropagation();
			e.preventDefault();

			if ($dropdown.is(':visible')) {
				closeDropdown();
			}
			else {
				populateDropdown();
				openDropdown();
			}
		});

		// Dropdown arrow keyboard handler
		$dropdownArrow.on('keydown', function(e) {
			switch (e.key) {
				case ' ':
				case 'Enter':
					e.preventDefault();
					if ($dropdown.is(':visible')) {
						closeDropdown();
					}
					else {
						populateDropdown();
						openDropdown();
					}
					break;
				case 'ArrowDown':
					e.preventDefault();
					populateDropdown();
					openDropdown();
					break;
				case 'ArrowUp':
					e.preventDefault();
					populateDropdown();
					openDropdown();
					const allItems = $dropdown.find('.autocomplete-item');
					if (allItems.length > 0) {
						focusItem(allItems.length - 1);
					}
					break;
				case 'Escape':
					e.preventDefault();
					closeDropdown();
					break;
			}
		});

		// Dropdown list keyboard navigation
		$dropdown.on('keydown', function(e) {
			const allItems = $dropdown.find('.autocomplete-item');

			if (allItems.length === 0) return;

			switch (e.key) {
				case 'ArrowDown':
					e.preventDefault();
					let nextIndex = currentIndex + 1;
					if (nextIndex >= allItems.length) {
						nextIndex = 0;
					}
					focusItem(nextIndex);
					break;
				case 'ArrowUp':
					e.preventDefault();
					let prevIndex = currentIndex - 1;
					if (prevIndex < 0) {
						prevIndex = allItems.length - 1;
					}
					focusItem(prevIndex);
					break;
				case 'Enter':
					e.preventDefault();
					if (currentIndex >= 0 && currentIndex < allItems.length) {
						$(allItems[currentIndex]).click();
					}
					break;
				case 'Escape':
					e.preventDefault();
					closeDropdown();
					$inputBox.focus();
					break;
				case 'Tab':
					closeDropdown();
					break;
			}
		});

		// Store references for cleanup
		self.autocompleteDropdown = $dropdown[0];
		self.autocompleteInput = $inputBox[0];
		self.autocompleteContainer = $autocompleteContainer[0];
	}

	setupScrollListener() {
		const hostNavigator = this.#getNavigatorParent().querySelector('.host-navigator');
		if (hostNavigator) {
			// The navigator container is re-parented, never recreated: drop the previous handler
			// or they stack one per refresh.
			if (this._navScrollHandler) {
				this._navScrollTarget?.removeEventListener('scroll', this._navScrollHandler);
			}
			this._navScrollHandler = () => {
				this.#currentScrollTop = hostNavigator.scrollTop;
			};
			this._navScrollTarget = hostNavigator;
			hostNavigator.addEventListener('scroll', this._navScrollHandler);
		}
	}

	scrollToSelection() {
		const hostNavigator = this.#getNavigatorParent().querySelector('.host-navigator');
		if (!hostNavigator) return;

		// A group selection is highlighted with .nav-selected (scroll to its group node); a host
		// selection carries the tree's item-selected class (scroll to the host row itself) - the
		// search box and profile restore select hosts without any group highlight.
		const selectedHost = hostNavigator.querySelector('.' + CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED);
		const selectedItem = hostNavigator.querySelector('.nav-selected');
		const target = selectedHost ?? selectedItem?.closest('.navigation-tree-node-is-group');
		// In pinned mode the scrolling element is the popover BODY (the popover itself is
		// overflow:hidden since the header-strip restructure).
		const container = this.#header_pin_active
			? this.#header_popover_body
			: this._container.querySelector('.dashboard-grid-widget-contents');
		if (!container) return;
		const offset = 80;
		if (target) {
			const containerRect = container.getBoundingClientRect();
			const elementRect = target.getBoundingClientRect();
			const scrollToAdjustment = elementRect.top - containerRect.top - offset;
			container.scrollTop += scrollToAdjustment;
		}
		else {
			hostNavigator.scrollTop = this.#currentScrollTop;
		}
	}

	processNodes(response) {
		const nodes = this.#navRoot().querySelectorAll('[data-group_identifier]');
		const group_array = Array.from(nodes);
		this.all_group_ids = [];

		group_array.forEach(node => {
			const group_identity = JSON.parse(node.getAttribute('data-group_identifier'));
			const group_identity_s = group_identity.join('/');
			const groupID = this.findGroupId(response.hosts, group_identity_s);
			if (!groupID) {
				return;
			}

			node.setAttribute('data-group_id', groupID);
			this.all_group_ids.push(groupID);

			const infoDiv = node.querySelector('.navigation-tree-node-info');
			if (infoDiv) {
				infoDiv.classList.add('nav-hoverable');

				const nameSpan = infoDiv.querySelector('.navigation-tree-node-info-name');
				if (nameSpan) {
					nameSpan.setAttribute('tabindex', '0');

					nameSpan.addEventListener('keydown', (event) => {
						if (event.key !== 'Enter' && event.key !== ' ') return;
						event.preventDefault();
						event.stopPropagation();
						nameSpan.click();
					});
				}

				infoDiv.addEventListener('click', (event) => {
					const isPrimaryClick = event.target.closest('.navigation-tree-node-info-primary span');
					const isHelperClick = event.target.closest('button');

					if (isPrimaryClick && !isHelperClick) {
						event.stopPropagation();
						if (document.querySelector('.is-loading') !== null) {
							infoDiv.classList.add('waiting');
							setTimeout(() => infoDiv.classList.remove('waiting'), 500);
							this.showTooltip(
								infoDiv,
								t('Previous request has not finished. Please wait...') + '\n'
									+ t('A previous request is complete when all widgets stop showing the CSS spinner.') + '\n'
									+ t('You can continue to expand levels of the tree by clicking the triangle key.')
							);
							return;
						}

						this.hideGroupNodes();
						this.#selected_groupid = groupID;
						this.markSelected(infoDiv);
						this.refreshTree();
						this.scrollToSelection();
					}
				});
			}
		});
	}

	showTooltip(target, message) {
		document.querySelectorAll('.tooltip-warning').forEach(el => el.remove());

		const tooltip = document.createElement('div');
		tooltip.className = 'tooltip-warning';

		// Static svg markup only; the message lands as plain text (textContent) - line
		// breaks come from \n + the pre-line rule on .tooltip-text.
		tooltip.innerHTML = `
			<svg viewBox="0 0 24 24" width="18" height="18" fill="none" xmlns="http://www.w3.org/2000/svg">
				<polygon points="12,2 22,22 2,22" fill="#FFD54F"/>
				<text x="12" y="18" font-size="14" text-anchor="middle" fill="#000">!</text>
			</svg>
		`;

		const text = document.createElement('div');
		text.className = 'tooltip-text';
		text.textContent = message;

		tooltip.appendChild(text);

		document.body.appendChild(tooltip);

		const rect = target.getBoundingClientRect();
		tooltip.style.top = rect.top + window.scrollY - tooltip.offsetHeight - 8 + "px";
		tooltip.style.left = rect.left + window.scrollX + rect.width / 2 - tooltip.offsetWidth / 2 + "px";

		requestAnimationFrame(() => tooltip.classList.add('show'));

		setTimeout(() => {
			tooltip.classList.remove('show');
			tooltip.addEventListener('transitionend', () => tooltip.remove(), { once: true });
		}, 3000);
	}

	markSelected(node) {
		if (node.classList.contains('nav-selected')) {
			node.classList.remove('nav-selected');
			this.#selected_groupid = '000000';
		}
		else {
			this.#navRoot().querySelectorAll('.nav-selected').forEach(el => el.classList.remove('nav-selected'));
			node.classList.add('nav-selected');
		}
		this.#group_manually_selected = true;
		this.#last_select_kind = 'group';
		this.#broadcastGroup();
		// Keep last-seen in sync with our own write so this page's refreshes do not treat it
		// as a foreign change.
		this.#last_seen_profile_groupid = (this.#selected_groupid === '000000' || this.#selected_groupid === null)
			? '' : String(this.#selected_groupid);
		this.#storeLastSelection('hostgroupid', this.#selected_groupid);
		this.#syncHeaderLabel();
	}

	selectAndHighlightNodes() {
		const nodes = this.#navRoot().querySelectorAll('[data-group_id]');
		if (this.#selected_groupid !== null) {
			if (this.#selected_groupid === '000000') {
				this.#broadcastGroup();
			}
			else {
				let groupExists = false;
				for (const node of nodes) {
					if (node.getAttribute('data-group_id') === this.#selected_groupid) {
						const reloadInfoDiv = node.querySelector('.navigation-tree-node-info');
						reloadInfoDiv.classList.add('nav-selected');
						this.#broadcastGroup();
						groupExists = true;
						break;
					}
				}

				if (!groupExists) {
					this.#last_broadcast_groupid = '000000';
					this.broadcast({
						[CWidgetsData.DATA_TYPE_HOST_GROUP_ID]: ['000000'],
						[CWidgetsData.DATA_TYPE_HOST_GROUP_IDS]: ['000000']
					});
				}
			}

			this.refreshTree();
		}
	}

	refreshTree() {
		this.#navRoot().querySelectorAll('.navigation-tree-node').forEach(node => {
			const infoDiv = node.querySelector('.navigation-tree-node-info');
			const arrowSpan = infoDiv?.querySelector('.navigation-tree-node-info-arrow span');

			if (arrowSpan) {
				if (node.classList.contains('navigation-tree-node-is-open')) {
					arrowSpan.classList.add('arrow-down');
					arrowSpan.classList.remove('arrow-right');
				}
				else {
					arrowSpan.classList.add('arrow-right');
					arrowSpan.classList.remove('arrow-down');
				}
			}

			// Host-selected rows get the same render-state reveal as group selections:
			// ancestors open via classList only - never through the toggle event path
			// that writes open_groups (a programmatic reveal is not a user choice).
			if (node.classList.contains('nav-selected') || node.querySelector('.nav-selected')
					|| node.classList.contains(CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED)
					|| node.querySelector('.' + CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED)) {
				let current = node;

				while (true) {
					const childrenContainer = current.parentElement;
					if (!childrenContainer || !childrenContainer.classList.contains('navigation-tree-node-children')) break;

					const parentNode = childrenContainer.parentElement;
					if (!parentNode || !parentNode.classList.contains('navigation-tree-node')) break;

					if (!parentNode.classList.contains('navigation-tree-node-is-open')) {
						parentNode.classList.add('navigation-tree-node-is-open');
						const parentInfoDiv = parentNode.querySelector('.navigation-tree-node-info');
						const parentArrowSpan = parentInfoDiv?.querySelector('.navigation-tree-node-info-arrow span');
						if (parentArrowSpan) {
							parentArrowSpan.classList.add('arrow-down');
							parentArrowSpan.classList.remove('arrow-right');
						}
					}

					current = parentNode;
				}
			}
		});

		const selectedNode = this.#navRoot().querySelector('.nav-selected');
		if (selectedNode) {
			const selectedGroupNode = selectedNode.closest('.navigation-tree-node.navigation-tree-node-is-group');
			if (selectedGroupNode && !selectedGroupNode.classList.contains('navigation-tree-node-is-open')) {
				selectedGroupNode.classList.add('navigation-tree-node-is-open');
				const infoDiv = selectedGroupNode.querySelector('.navigation-tree-node-info');
				const arrowSpan = infoDiv?.querySelector('.navigation-tree-node-info-arrow span');
				if (arrowSpan) {
					arrowSpan.classList.add('arrow-down');
					arrowSpan.classList.remove('arrow-right');
				}
			}
		}

		// Host twin of the block above: the walk opens the containing group's
		// ancestors; the containing group itself opens here.
		const selectedHostRow = this.#navRoot().querySelector('.' + CNavigationTree.ZBX_STYLE_NODE_IS_SELECTED);
		if (selectedHostRow) {
			const hostGroupNode = selectedHostRow.closest('.navigation-tree-node.navigation-tree-node-is-group');
			if (hostGroupNode && !hostGroupNode.classList.contains('navigation-tree-node-is-open')) {
				hostGroupNode.classList.add('navigation-tree-node-is-open');
				const infoDiv = hostGroupNode.querySelector('.navigation-tree-node-info');
				const arrowSpan = infoDiv?.querySelector('.navigation-tree-node-info-arrow span');
				if (arrowSpan) {
					arrowSpan.classList.add('arrow-down');
					arrowSpan.classList.remove('arrow-right');
				}
			}
		}
	}

	onClearContents() {
		if (this.#host_navigator !== null) {
			this.#host_navigator.destroy();
			this.#host_navigator = null;
		}

		if (this._autocompleteRepositionHandler) {
			window.removeEventListener('scroll', this._autocompleteRepositionHandler, true);
			window.removeEventListener('resize', this._autocompleteRepositionHandler, true);
			this._autocompleteRepositionHandler = null;
		}

		if (this._autocompleteOutsideClickHandler) {
			document.removeEventListener('click', this._autocompleteOutsideClickHandler);
			this._autocompleteOutsideClickHandler = null;
		}

		if (this._autocompleteRafId) {
			cancelAnimationFrame(this._autocompleteRafId);
			this._autocompleteRafId = null;
		}

		if (this._autocompleteDragObserver) {
			this._autocompleteDragObserver.disconnect();
			this._autocompleteDragObserver = null;
		}

		if (this.autocompleteDropdown && this.autocompleteDropdown.parentNode) {
			this.autocompleteDropdown.remove();
			this.autocompleteDropdown = null;
		}

		if (this._treeKeydownHandler) {
			const container = this.#navRoot()?.querySelector('.host-navigator');
			if (container) {
				container.removeEventListener('keydown', this._treeKeydownHandler);
			}
			this._treeKeydownHandler = null;
		}

		this._body?.classList.remove('hostnav-header-stub');
	}
}
