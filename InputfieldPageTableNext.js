/**
 * InputfieldPageTableNext
 *
 * Vanilla JS, jQuery is not required. Everything that belongs to the admin theme (modal, confirm,
 * alert, sorting) goes through PageTableNext.ui: AdminThemeBridge's services when available
 * (Bridge.dialog, Bridge.sortable, Bridge.confirm), otherwise the ProcessWire core ones
 * (pwModalWindow, jQuery UI sortable, ProcessWire.confirm/alert).
 *
 * COPYRIGHT NOTICE
 * Copyright (c) 2025 Neue Rituale GbR
 * @author NR <code@neuerituale.com>
 * @license MIT
 */

/**
 * Content element preview, rendered into its own shadow DOM.
 * Can be extended, see README "Extend Custom Element".
 */
class PtnContent extends HTMLElement {
	constructor() {
		super();
		this.attachShadow({ mode: 'open' });
	}

	connectedCallback() {
		this.attachTemplate();
	}

	/**
	 * Move the preview rendered with the page (<template id="content">) into the shadow root
	 *
	 * The parser may connect the element before its children are parsed: then try again when the
	 * document is parsed. Runs once, moving the row (sorting) connects the element again.
	 */
	attachTemplate() {
		if(this.shadowRoot.childNodes.length || this.hasAttribute('data-lazy')) return;
		const template = this.querySelector('template#content');
		if(template) {
			this.shadowRoot.append(template.content);
			this.loaded();
		} else if(document.readyState === 'loading') {
			document.addEventListener('DOMContentLoaded', () => this.attachTemplate(), { once: true });
		} else {
			setTimeout(() => { if(this.querySelector('template#content')) this.attachTemplate(); });
		}
	}

	/**
	 * Set the preview markup (lazy loading)
	 * @param {string|TrustedHTML} markup
	 */
	setContent(markup) {
		const template = document.createElement('template');
		template.innerHTML = markup;
		this.shadowRoot.replaceChildren(template.content);
		this.setAttribute('data-loaded', '');
		this.loaded();
	}

	/**
	 * The preview is in the shadow root: init your scripts there, e.g.
	 * document.addEventListener('ptn:preview-loaded', e => Alpine.initTree(e.target.shadowRoot))
	 */
	loaded() {
		this.dispatchEvent(new CustomEvent('ptn:preview-loaded', { bubbles: true, composed: true }));
	}
}

if(!customElements.get('ptn-content')) customElements.define('ptn-content', PtnContent);

// also global when this file runs as ES module (AdminThemeBridge imports it for ajax loaded fields)
if(!window.PtnContent) window.PtnContent = customElements.get('ptn-content');

(function(window, document) {
	'use strict';

	// loaded twice (classic script and Bridge component module): keep the first instance
	if(window.PageTableNext && window.PageTableNext.Field) return;

	const PageTableNext = window.PageTableNext = window.PageTableNext || {};

	/**
	 * Custom actions for content elements: PageTableNext.actions.actionMyaction = function(params, event) {}
	 * (alias: jQuery.InputfieldPageTableNextContentElementCustomActions)
	 */
	PageTableNext.actions = PageTableNext.actions || {};

	/**
	 * Custom actions for the field (alias: jQuery.InputfieldPageTableNextCustomAction)
	 */
	PageTableNext.fieldActions = PageTableNext.fieldActions || {};

	/** @type {WeakMap<Element, Field|ContentElement>} */
	const instances = new WeakMap();

	/* ============================================================== Utilities */

	const store = {
		get(key) { try { return window.sessionStorage.getItem(key); } catch(e) { return null; } },
		set(key, value) { try { window.sessionStorage.setItem(key, value); } catch(e) { /**/ } },
		remove(key) { try { window.sessionStorage.removeItem(key); } catch(e) { /**/ } },
	};

	const util = {

		isObject: item => !!item && typeof item === 'object' && !Array.isArray(item),

		isFunction: obj => typeof obj === 'function',

		ucFirst: str => str.charAt(0).toUpperCase() + str.slice(1),

		/**
		 * Read a data attribute as boolean ("", "0" and "false" are false)
		 * @param value
		 * @returns {boolean}
		 */
		toBool(value) {
			if(typeof value === 'boolean') return value;
			if(value === undefined || value === null) return false;
			value = String(value).trim().toLowerCase();
			return !(value === '' || value === '0' || value === 'false');
		},

		parseJSON(value, fallback = null) {
			try { return JSON.parse(value); } catch(e) { return fallback; }
		},

		/**
		 * Show or hide an element. Falls back to `display` if a stylesheet hides it.
		 * @param {Element|null} el
		 * @param {boolean} visible
		 * @param {string} display
		 */
		show(el, visible, display = 'inline-flex') {
			if(!el) return;
			el.style.display = visible ? '' : 'none';
			if(visible && window.getComputedStyle(el).display === 'none') el.style.display = display;
		},

		showAll(root, selector, visible, display = 'inline-flex') {
			root.querySelectorAll(selector).forEach(el => util.show(el, visible, display));
		},

		isShown: el => !!el && window.getComputedStyle(el).display !== 'none',

		/**
		 * Slide an element open or closed (like jQuery slideDown/slideUp)
		 * @param {HTMLElement|null} el
		 * @param {boolean} open
		 * @param {number} duration
		 * @param {string} display
		 */
		slide(el, open, duration = 180, display = 'block') {
			if(!el) return;

			if(el._ptnAnimation) {
				if(el._ptnAnimationOpen === open) return; // already on its way
				el._ptnAnimation.cancel();
			}

			if(open === util.isShown(el)) return;

			if(!duration || !el.animate) {
				el.style.display = open ? display : 'none';
				return;
			}

			if(open) el.style.display = display;
			const height = el.scrollHeight;
			const overflow = el.style.overflow;
			el.style.overflow = 'hidden';

			const animation = el.animate(
				open
					? [{ height: '0px' }, { height: height + 'px' }]
					: [{ height: height + 'px' }, { height: '0px' }],
				{ duration, easing: 'ease' }
			);
			el._ptnAnimation = animation;
			el._ptnAnimationOpen = open;

			const done = () => {
				el.style.overflow = overflow;
				if(el._ptnAnimation === animation) el._ptnAnimation = null;
			};
			animation.onfinish = () => { if(!open) el.style.display = 'none'; done(); };
			animation.oncancel = done;
		},

		/**
		 * Dispatch a bubbling native event (jQuery handlers receive it too)
		 */
		emit(el, type, detail = undefined) {
			if(el) el.dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));
		},

		/**
		 * CSRF token of the current admin form
		 * @returns {Object}
		 */
		postToken() {
			const input = document.querySelector('input._post_token');
			return input && input.name ? { [input.name]: input.value } : {};
		},

		/**
		 * POST form data (with CSRF token) and parse the JSON answer
		 * @param {string} url
		 * @param {Object} data
		 * @returns {Promise<Object>}
		 */
		post(url, data = {}) {
			return fetch(url, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
					'X-Requested-With': 'XMLHttpRequest'
				},
				body: new URLSearchParams(Object.assign({}, data, util.postToken()))
			}).then(r => r.json());
		},

		/**
		 * Run inline scripts of markup that was inserted with innerHTML
		 * @param {Element} container
		 */
		runScripts(container) {
			const theme = window.ProcessWireAdminTheme;
			if(theme && util.isFunction(theme.runScripts)) return theme.runScripts(container);
			container.querySelectorAll('script').forEach(old => {
				const script = document.createElement('script');
				Array.from(old.attributes).forEach(attr => script.setAttribute(attr.name, attr.value));
				script.text = old.text;
				old.replaceWith(script);
			});
		},

		/**
		 * Store an instance in jQuery's data store for backwards compatibility
		 */
		jqueryData(el, key, value) {
			const $ = window.jQuery;
			if($ && el) $.data(el, key, value);
		},
	};

	PageTableNext.util = util;

	/* ============================================================== Admin theme adapter */

	const ui = PageTableNext.ui = {

		/** @returns {Object|null} AdminThemeBridge runtime */
		bridge() { return window.Bridge || null; },

		/**
		 * Markup for innerHTML (Trusted Types policy of the admin theme, if any)
		 * @param {string} markup
		 */
		html(markup) {
			const theme = window.ProcessWireAdminTheme;
			return theme && theme.trusted && util.isFunction(theme.trusted.html) ? theme.trusted.html(markup) : markup;
		},

		/**
		 * @param {string} message
		 * @returns {Promise<boolean>}
		 */
		confirm(message) {
			const bridge = ui.bridge();
			if(bridge && util.isFunction(bridge.confirm)) return Promise.resolve(bridge.confirm(message)).then(Boolean);
			if(window.ProcessWire && util.isFunction(window.ProcessWire.confirm)) {
				return new Promise(resolve => window.ProcessWire.confirm(message, () => resolve(true), () => resolve(false)));
			}
			return Promise.resolve(window.confirm(message));
		},

		/**
		 * @param {string} message
		 */
		alert(message) {
			if(window.ProcessWire && util.isFunction(window.ProcessWire.alert)) return window.ProcessWire.alert(message);
			window.alert(message);
		},

		/**
		 * Show messages with the Notifications module (if installed)
		 * @param {string[]} messages
		 */
		notify(messages) {
			const notifications = window.Notifications;
			if(!notifications || !util.isFunction(notifications.message) || !messages.length) return;
			setTimeout(() => messages.forEach(message => notifications.message(message)), 500);
		},

		/**
		 * Make the children of a list sortable
		 * @param {HTMLElement} list
		 * @param {{items?: string, handle?: string, start?: Function, stop?: Function, update?: Function}} options callbacks get the moved element
		 * @returns {Promise<Function>} cleanup
		 */
		sortable(list, options = {}) {
			const call = (name, item) => { if(util.isFunction(options[name])) options[name](item); };
			const items = options.items || 'tr';
			// controls inside the handle don't start a drag
			const cancel = 'a, button, input, textarea, select, option, label';
			const noop = () => {};

			const bridge = ui.bridge();
			if(bridge && util.isFunction(bridge.sortable)) {
				return Promise.resolve(bridge.sortable(list, {
					items,
					handle: options.handle || undefined,
					cancel,
					threshold: 4,
					start: item => call('start', item),
					stop: item => call('stop', item),
					update: item => call('update', item),
				})).then(cleanup => util.isFunction(cleanup) ? cleanup : noop);
			}

			const $ = window.jQuery;
			if($ && $.fn && $.fn.sortable) {
				const $list = $(list);
				$list.sortable({
					axis: 'y',
					items: '> ' + items,
					handle: options.handle || false,
					cancel,
					distance: 4,
					forcePlaceholderSize: true,
					tolerance: 'pointer',
					start: (e, u) => {
						call('start', u.item[0]);
						// the callback may change the item size (collapse while sorting): jQuery UI fixed the
						// helper height and sized the placeholder before, sync both and recalculate positions
						u.helper.css('height', '');
						u.placeholder.css('height', u.helper.outerHeight() + 'px');
						$list.sortable('refreshPositions');
					},
					stop: (e, u) => call('stop', u.item[0]),
					update: (e, u) => call('update', u.item[0]),
				});
				return Promise.resolve(() => { try { $list.sortable('destroy'); } catch(e) { /**/ } });
			}

			console.warn('PageTableNext: no sortable implementation found (Bridge.sortable or jQuery UI).');
			return Promise.resolve(noop);
		},

		/**
		 * Open a page add/edit screen in a modal
		 * @param {string} url
		 * @param {{source?: Element, onClose?: Function}} options onClose gets {pageId}
		 */
		modal(url, options = {}) {
			const onClose = util.isFunction(options.onClose) ? options.onClose : () => {};
			const bridge = ui.bridge();

			if(bridge && bridge.dialog && util.isFunction(bridge.dialog.open)) {
				let pageId = 0;
				bridge.dialog.open(url, 'large', {
					source: options.source,
					buttons: '#content form button.ui-button[type=submit], #pw-content-body form button.ui-button[type=submit]',
					errors: '.NoticeError, .NoticeWarning, .ui-state-error',
					autoclose: (win, doc) => !doc.getElementById('ProcessPageAdd'),
					onLoad: doc => {
						doc.querySelectorAll(ui.modalHideSelector).forEach(el => {
							((el.tagName === 'A' && el.closest('li')) || el).style.display = 'none';
						});
						pageId = ui.modalPageId(doc) || pageId;
					},
					onClose: () => onClose({ pageId }),
				});
				return;
			}

			if(util.isFunction(window.pwModalWindow) && window.jQuery) return ui.legacyModal(url, onClose);

			window.open(url, '_blank');
		},

		modalHideSelector: '#wrap_Inputfield_template, #wrap_template, #wrap_parent_id, #breadcrumbs ul.nav, #_ProcessPageEditDelete, #_ProcessPageEditChildren',

		modalPageId(doc) {
			const input = doc.getElementById('Inputfield_id');
			return input ? (parseInt(input.value, 10) || 0) : 0;
		},

		/**
		 * pwModalWindow (jQuery UI dialog) of the classic admin themes
		 * @param {string} url
		 * @param {Function} onClose
		 */
		legacyModal(url, onClose) {
			const $ = window.jQuery;
			let pageId = 0;

			const $iframe = window.pwModalWindow(url, { close: () => onClose({ pageId }) }, 'large');
			$iframe.css('opacity', 0);
			$iframe.closeOnSaveReady = false;
			setTimeout(() => $iframe.css('opacity', 1), 1000); // fallback

			$iframe.on('load', function() {
				const doc = $iframe[0].contentDocument;
				if(!doc) return $iframe.css('opacity', 1);

				// copy buttons and hide things we don't need in a modal context
				ui.legacyModalButtons($iframe, doc, '#content form button.ui-button[type=submit]');
				doc.querySelectorAll(ui.modalHideSelector).forEach(el => { el.style.display = 'none'; });

				// close magic
				$iframe.closeOnSave = !doc.getElementById('ProcessPageAdd');
				pageId = ui.modalPageId(doc) || pageId;

				if($iframe.closeOnSave && $iframe.closeOnSaveReady && !doc.querySelector('.NoticeError, .NoticeWarning, .ui-state-error')) {
					ui.notify(Array.from(doc.querySelectorAll('.NoticeMessage')).map(el => el.textContent));
					$iframe.dialog('close');
					return;
				}

				$iframe.css('opacity', 1);
			});

			return $iframe;
		},

		/**
		 * Move the submit buttons of the modal page into the dialog button pane
		 */
		legacyModalButtons($iframe, doc, selector) {
			const buttons = [];
			doc.querySelectorAll(selector).forEach(button => {
				const text = button.textContent;
				if(text.length && !buttons.some(b => b.text === text)) {
					buttons.push({
						text,
						'class': button.classList.contains('ui-priority-secondary') ? 'ui-priority-secondary' : '',
						click: () => {
							if($iframe.closeOnSave) $iframe.closeOnSaveReady = true;
							$iframe.closeOnSave = true;
							button.click();
						}
					});
				}
				button.style.display = 'none';
			});
			$iframe.setButtons(buttons);
		},
	};

	/* ============================================================== Custom action lookup + jQuery aliases */

	function findCustomAction(name, registry = 'actions') {
		const own = PageTableNext[registry];
		if(Object.prototype.hasOwnProperty.call(own, name) && util.isFunction(own[name])) return own[name];

		// actions registered on a jQuery object that is not the alias (jQuery loaded later)
		const $ = window.jQuery;
		const legacy = $ && (registry === 'actions' ? $.InputfieldPageTableNextContentElementCustomActions : $.InputfieldPageTableNextCustomAction);
		if(legacy && Object.prototype.hasOwnProperty.call(legacy, name) && util.isFunction(legacy[name])) return legacy[name];

		return null;
	}

	function bindJqueryAliases() {
		const $ = window.jQuery;
		if(!$) return;

		if(!$.InputfieldPageTableNextContentElementCustomActions) {
			/**
			 * Custom actions for content elements (jQuery alias, only available while jQuery is loaded)
			 * @deprecated Use PageTableNext.actions, it works without jQuery (e.g. under AdminThemeBridge).
			 * @see PageTableNext.actions
			 * @type {Object<string, function(*, Event): *>}
			 */
			$.InputfieldPageTableNextContentElementCustomActions = PageTableNext.actions;
		}

		if(!$.InputfieldPageTableNextCustomAction) {
			/**
			 * Custom actions for the field (jQuery alias, only available while jQuery is loaded)
			 * @deprecated Use PageTableNext.fieldActions, it works without jQuery.
			 * @see PageTableNext.fieldActions
			 * @type {Object<string, function(*, Event): *>}
			 */
			$.InputfieldPageTableNextCustomAction = PageTableNext.fieldActions;
		}
	}

	bindJqueryAliases();
	document.addEventListener('DOMContentLoaded', bindJqueryAliases);
	document.addEventListener('pw-legacy-loaded', bindJqueryAliases);

	/* ============================================================== Field */

	class Field {

		/**
		 * @param {HTMLElement} root <ptn-field>
		 * @param {Object} options
		 */
		constructor(root, options = {}) {
			this.root = root;
			this.el = root;
			this.options = Object.assign({}, Field.defaults, options);
			this.allowedTemplates = [];
			this.abort = new AbortController();
			this.sortableCleanup = null;
			this.sortableToken = 0;

			instances.set(root, this);
			util.jqueryData(root.closest('.InputfieldPageTableNext') || root, 'inputfieldPageTableNext', this);

			this.helper = this.buildHelper();
			this.init();
		}

		// jQuery getters for backwards compatibility (undefined without jQuery)

		/** @deprecated Use the element `this.root` (<ptn-field>). */
		get $context() { return window.jQuery ? window.jQuery(this.root) : undefined; }

		/** @deprecated Use the element `this.container`. */
		get $container() { return window.jQuery ? window.jQuery(this.container) : undefined; }

		/** @deprecated Use the element `this.table`. */
		get $table() { return window.jQuery ? window.jQuery(this.table) : undefined; }

		/** @deprecated Use the element `this.sortField`. */
		get $sortField() { return window.jQuery ? window.jQuery(this.sortField) : undefined; }

		/** @deprecated Use the element `this.emptymessage`. */
		get $emptymessage() { return window.jQuery ? window.jQuery(this.emptymessage) : undefined; }

		get tbody() { return this.table ? (this.table.tBodies[0] || this.table) : null; }

		buildHelper() {
			const field = this;
			const helper = {
				isObject: util.isObject,
				isFunction: util.isFunction,
				ucFirst: util.ucFirst,

				isContentElement: ce => (ce instanceof ContentElement) && ce.id > 0,

				getCEInstanceByElement(el) {
					if(el && el.jquery) el = el[0];
					const instance = el ? instances.get(el) : null;
					return instance instanceof ContentElement ? instance : null;
				},

				getCEInstanceByEvent(e) {
					const target = e.currentTarget instanceof Element ? e.currentTarget : e.target;
					return helper.getCEInstanceByElement(target && target.closest('tr'));
				},

				/**
				 * Add a content element to the clipboard, or clear it
				 * @param {ContentElement|null} value
				 */
				clipboard(value = null) {
					store.remove('ptn_clipboard_id');
					store.remove('ptn_clipboard_preview');
					store.remove('ptn_clipboard_template');

					if(value && helper.isContentElement(value)) {
						store.set('ptn_clipboard_id', value.id);
						store.set('ptn_clipboard_preview', helper.getPreviewHTML(value));
						store.set('ptn_clipboard_template', value.template);
					}

					util.emit(document, 'ptn:update');
				},

				/**
				 * Build the markup of the "insert copy" row
				 * @param {ContentElement} instance
				 * @returns {string}
				 */
				getPreviewHTML(instance) {
					const preview = instance.el.cloneNode(true);

					// insert in dom for correct display values
					field.tbody.appendChild(preview);

					preview.setAttribute('data-id', 0);
					preview.setAttribute('data-template', 0);
					preview.setAttribute('data-viewable', false);
					preview.setAttribute('data-publishable', false);
					preview.setAttribute('data-isunpublished', true);
					preview.setAttribute('data-editable', false);
					preview.setAttribute('data-deletable', false);
					preview.setAttribute('data-copyable', false);
					preview.setAttribute('data-uncopyable', true);
					preview.setAttribute('data-insertable', true);
					preview.setAttribute('data-unpuburl', '');
					preview.setAttribute('data-deleteurl', '');
					preview.setAttribute('data-iscopy', true); // mark as copy

					// init and prepare instance
					new ContentElement(preview, field);

					// remove collapsable area
					const collapse = preview.querySelector(instance.options.collapseSelector);
					if(collapse) collapse.remove();
					preview.remove();

					return preview.outerHTML;
				},
			};
			return helper;
		}

		getHelper() { return this.helper; }

		/**
		 * Find container, table, sort field and empty message
		 */
		refresh() {
			const o = this.options;
			this.container = this.root.querySelector(o.containerSelector);
			this.table = this.root.querySelector(o.tableSelector);
			this.sortField = this.root.querySelector(o.sortFieldSelector);
			this.emptymessage = this.root.querySelector(o.emptymessageSelector);
			return this;
		}

		initContentElements() {
			this.root.querySelectorAll(this.options.contentElementSelector).forEach(row => {
				if(!instances.has(row)) new ContentElement(row, this);
			});
			return this;
		}

		initSortable() {
			if(this.sortableCleanup) { this.sortableCleanup(); this.sortableCleanup = null; }
			const tbody = this.tbody;
			if(!tbody) return this;

			const token = ++this.sortableToken;
			const instance = item => this.helper.getCEInstanceByElement(item);

			// drag with the header of a content element, the whole row if a customized ptn-content.php has none
			const handle = tbody.querySelector(this.options.sortHandleSelector) ? this.options.sortHandleSelector : null;

			ui.sortable(tbody, {
				items: 'tr',
				handle,
				start: item => {
					// collapse while sorting
					const ce = instance(item);
					if(ce && !ce.collapsed) {
						ce._uncollapseOnStop = true;
						ce.collapsed = true;
						ce.update(true);
					}
				},
				stop: item => {
					// uncollapse on stop sorting
					const ce = instance(item);
					if(ce && ce._uncollapseOnStop) {
						delete ce._uncollapseOnStop;
						ce.collapsed = false;
						ce.update(true);
					}
				},
				update: item => {
					util.emit(this.root.closest('.Inputfield'), 'sorted', item);
					this.updateSorting();
				},
			}).then(cleanup => {
				if(token !== this.sortableToken || this.destroyed) cleanup();
				else this.sortableCleanup = cleanup;
			});

			return this;
		}

		initAllowedTemplates() {
			this.allowedTemplates = [];
			this.root.querySelectorAll(this.options.actionAddSelector).forEach(el => {
				if(!el.dataset.url) return;
				const url = new URL(el.dataset.url, window.location.href);
				if(url.searchParams.has('template_id')) this.allowedTemplates.push(parseInt(url.searchParams.get('template_id'), 10));
			});
			return this;
		}

		updateSorting() {
			const ids = this.getContentElements({ onlyIds: true, includeDeleted: true, includeCopies: true });
			if(this.sortField) this.sortField.value = ids.join('|');
			return this;
		}

		/**
		 * @param {{includeDeleted?: boolean, includeCopies?: boolean, onlyIds?: boolean}} options
		 * @returns {ContentElement[]|number[]}
		 */
		getContentElements(options = {}) {
			options = Object.assign({ includeDeleted: false, includeCopies: false, onlyIds: false }, options);

			const result = [];
			this.root.querySelectorAll(this.options.contentElementSelector).forEach(row => {
				const instance = this.helper.getCEInstanceByElement(row);
				if(!instance) return;
				if(!options.includeCopies && !instance.id) return;
				if(instance.options.isDeleted && !options.includeDeleted) return;
				result.push(options.onlyIds ? instance.id : instance);
			});
			return result;
		}

		/**
		 * Call action{Name} on the content element of the clicked node
		 */
		handleAction(e, node, action, params = undefined) {

			// allow cmd/ctrl+click to open a real link natively (e.g. in a new tab)
			const link = node.closest('a[href]');
			const href = link ? link.getAttribute('href') : '';
			if((e.metaKey || e.ctrlKey) && href && href !== '#') {
				e.stopPropagation();
				return;
			}

			e.preventDefault();
			e.stopPropagation();

			// ignore clicks while the action is running (double clicks)
			if(node.closest('[aria-busy="true"]')) return;

			const contentElement = this.helper.getCEInstanceByElement(node.closest('tr'));
			const method = contentElement ? contentElement['action' + util.ucFirst(action)] : null;

			if(!util.isFunction(method)) {
				console.info('ContentElementInstance has no action with name: "action' + util.ucFirst(action) + '"');
				return;
			}

			const result = method.call(contentElement, params, e);
			if(result && util.isFunction(result.catch)) result.catch(() => {});
			return result;
		}

		/**
		 * Call a custom action, register it in PageTableNext.actions.actionMyaction = function(params, event) {}
		 */
		handleCustomAction(e, node) {
			const data = util.parseJSON(node.dataset.actioncustom, {}) || {};

			if(!data.name) {
				console.info('Missing name property in "data-actioncustom".');
				return;
			}

			const actionName = 'action' + util.ucFirst(data.name);
			const action = findCustomAction(actionName);
			if(!action) {
				console.info('Missing action "' + actionName + '" in "PageTableNext.actions"');
				return;
			}

			if(data.prevents ?? true) {
				e.preventDefault();
				e.stopPropagation();
			}

			const result = action.call(this.helper.getCEInstanceByElement(node.closest('tr')), data.params ?? undefined, e);
			if(result && util.isFunction(result.catch)) result.catch(() => {});
			return result;
		}

		/**
		 * Toggle all orphan checkboxes ("Select all")
		 */
		handleOrphansAll(e, node) {
			e.preventDefault();
			const wrapper = node.closest(this.options.orphansSelector);
			const inputs = wrapper ? Array.from(wrapper.querySelectorAll('input[type=checkbox]')) : [];
			const checked = !(inputs[0] && inputs[0].checked);
			inputs.forEach(input => {
				if(input.checked === checked) return;
				input.checked = checked;
				input.dispatchEvent(new Event('change', { bubbles: true }));
			});
		}

		/**
		 * Add new content element
		 */
		handleAdd(e, node) {
			e.preventDefault();
			return new Promise(resolve => {
				this.dialog(node.dataset.url, result => {
					const url = new URL(this.options.containerUrl, window.location.href);
					if(result.pageId > 0) {
						url.searchParams.append('InputfieldPageTableAdd', result.pageId);
						// the element comes from the "add new" dialog: it is discarded if it has never been saved
						url.searchParams.append('ptnDialog', '1');
					}
					this.reload(url).then(resolve, resolve);
				}, node.querySelector('button') || node);
			});
		}

		/**
		 * Open dialog for add or edit content elements
		 * @param {string} url
		 * @param {Function|null} onClose gets {pageId, modalPageId}
		 * @param {Element|undefined} source
		 */
		dialog(url, onClose = null, source = undefined) {
			ui.modal(url, {
				source,
				onClose: result => {
					if(util.isFunction(onClose)) onClose.call(this, { pageId: result.pageId, modalPageId: result.pageId });
				}
			});
		}

		/**
		 * Reload content element table and keep the current sorting
		 * @param {URL|string|undefined} url
		 * @returns {Promise<void>}
		 */
		reload(url = undefined) {
			if(url === undefined) url = this.options.containerUrl;
			if(!(url instanceof URL)) url = new URL(url.toString(), window.location.href);

			const ids = this.getContentElements({ onlyIds: true, includeDeleted: true, includeCopies: true });
			if(ids.length) url.searchParams.append('InputfieldPageTableSort', ids.join(','));

			return fetch(url, { method: 'GET', headers: { 'X-Requested-With': 'XMLHttpRequest' } })
				.then(r => r.text())
				.then(data => {
					this.container.innerHTML = ui.html(data);
					util.runScripts(this.container);
					this.refresh();
					this.container.querySelectorAll('.Inputfield').forEach(el => util.emit(el, 'reloaded', 'InputfieldPageTable'));
					this.initContentElements().initSortable().update();
				});
		}

		/**
		 * Update table, show/hide copied preview and empty message
		 */
		update() {
			const tbody = this.tbody;
			if(!tbody) return;

			// remove copied preview
			tbody.querySelectorAll('[data-iscopy]').forEach(el => el.remove());

			// show copied preview
			const copiedId = parseInt(store.get('ptn_clipboard_id'), 10);
			const templateId = parseInt(store.get('ptn_clipboard_template'), 10);
			const previewHTML = store.get('ptn_clipboard_preview');
			if(copiedId > 0 && previewHTML && this.allowedTemplates.includes(templateId)) {
				tbody.insertAdjacentHTML('beforeend', ui.html(previewHTML));
				if(tbody.lastElementChild) new ContentElement(tbody.lastElementChild, this);
			}

			// show/hide empty message
			const contentElements = this.getContentElements();
			util.show(this.emptymessage, !contentElements.length, 'block');

			// update instances
			contentElements.forEach(instance => instance.update());
			this.updateToolbar();
		}

		hideUnpublishedStorageKey() { return 'ptn_hide_unpublished_' + (this.fieldname || ''); }

		/**
		 * Toolbar actions above the list
		 * @param {Event} e
		 * @param {HTMLElement} node button with data-ptn-toolbar
		 */
		handleToolbar(e, node) {
			e.preventDefault();
			e.stopPropagation();
			const action = node.dataset.ptnToolbar;
			if(action === 'toggleCollapseAll') this.toggleCollapseAll();
			else if(action === 'toggleUnpublished') this.toggleUnpublished();
		}

		/**
		 * Show the toolbar in the header of the field, between label and open/collapse icon
		 *
		 * Stays above the list if the field has no visible header (e.g. "skip label"). The header toggles
		 * the field: clicks on the toolbar are handled here and don't reach it.
		 */
		moveToolbarToHeader() {
			const wrap = this.root.closest('.Inputfield');
			const header = wrap ? wrap.querySelector(':scope > .InputfieldHeader') : null;
			if(!this.toolbar || !header || getComputedStyle(header).display === 'none' || header.classList.contains('InputfieldHeaderHidden')) return;

			// a toolbar of a previous instance (field reloaded)
			header.querySelectorAll(':scope > ' + this.options.toolbarSelector).forEach(el => { if(el !== this.toolbar) el.remove(); });

			const icon = header.querySelector(':scope > .toggle-icon');
			header.insertBefore(this.toolbar, icon ? icon.nextSibling : null);
			this.toolbar.classList.add('InputfieldPageTableNextToolbarHeader');
			this.toolbar.addEventListener('click', e => {
				const node = e.target.closest(this.options.toolbarActionSelector);
				if(node) this.handleToolbar(e, node);
				else e.stopPropagation();
			}, { signal: this.abort.signal });
		}

		/**
		 * Collapse all content elements as soon as one is open, otherwise expand all
		 * @param {boolean|undefined} collapse force state
		 * @returns {Field}
		 */
		toggleCollapseAll(collapse = undefined) {
			const all = this.getContentElements();
			const visible = all.filter(ce => !(this.hideUnpublished && ce.options.isUnpublished));
			if(typeof collapse !== 'boolean') collapse = visible.some(ce => !ce.collapsed);
			// collapse also hidden elements, expand only the visible ones (no previews for hidden elements)
			(collapse ? all : visible).forEach(ce => { if(ce.collapsed !== collapse) ce.actionToggleCollapse(collapse); });
			this.updateToolbar();
			return this;
		}

		/**
		 * Hide or show unpublished content elements (state per field in sessionStorage)
		 * @param {boolean|undefined} hide force state
		 * @returns {Field}
		 */
		toggleUnpublished(hide = undefined) {
			this.hideUnpublished = typeof hide === 'boolean' ? hide : !this.hideUnpublished;
			store.set(this.hideUnpublishedStorageKey(), this.hideUnpublished);
			this.root.classList.toggle('ptn-hide-unpublished', this.hideUnpublished);
			this.updateToolbar();
			return this;
		}

		/**
		 * Update labels/visibility of the toolbar; batched, content elements call it on every update
		 */
		updateToolbar() {
			if(!this.toolbar || this.toolbarUpdateQueued) return;
			this.toolbarUpdateQueued = true;
			queueMicrotask(() => {
				this.toolbarUpdateQueued = false;
				if(this.destroyed || !this.toolbar) return;

				const m = this.messages;
				const all = this.getContentElements();
				const unpublished = all.filter(ce => ce.options.isUnpublished);
				const visible = this.hideUnpublished ? all.filter(ce => !ce.options.isUnpublished) : all;
				const anyExpanded = visible.some(ce => !ce.collapsed);

				const collapseButton = this.toolbar.querySelector('[data-ptn-toolbar="toggleCollapseAll"]');
				if(collapseButton) {
					util.show(collapseButton, visible.length > 0);
					this.setToolbarButton(collapseButton, anyExpanded ? m.collapseAll : m.expandAll, anyExpanded ? 'fa-angle-double-up' : 'fa-angle-double-down', anyExpanded);
				}

				const unpubButton = this.toolbar.querySelector('[data-ptn-toolbar="toggleUnpublished"]');
				if(unpubButton) {
					util.show(unpubButton, unpublished.length > 0 || this.hideUnpublished);
					this.setToolbarButton(unpubButton, this.hideUnpublished ? m.showUnpublished : m.hideUnpublished, this.hideUnpublished ? 'fa-eye' : 'fa-eye-slash', this.hideUnpublished);
					const count = unpubButton.querySelector('.InputfieldPageTableNextToolbarCount');
					if(count) count.textContent = unpublished.length ? String(unpublished.length) : '';
				}

				this.toolbar.hidden = !all.length;
			});
		}

		/**
		 * @param {HTMLElement} button
		 * @param {string} label
		 * @param {string} icon Font Awesome class
		 * @param {boolean} pressed
		 */
		setToolbarButton(button, label, icon, pressed) {
			const span = button.querySelector('span:not([class])');
			if(span) span.textContent = label;
			const i = button.querySelector('i');
			if(i) i.className = 'fa fa-fw ' + icon;
			button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
		}

		/**
		 * Delegated click handling, in DOM order from the target up (like jQuery delegation)
		 * @param {MouseEvent} e
		 */
		onClick(e) {
			const o = this.options;
			const handlers = [
				[o.actionAddSelector, node => this.handleAdd(e, node)],
				[o.actionUnpubSelector, node => this.handleAction(e, node, 'unpub')],
				[o.actionEditSelector, node => this.handleAction(e, node, 'edit')],
				[o.actionDeleteSelector, node => this.handleAction(e, node, 'delete')],
				[o.actionToggleCollapseSelector, node => this.handleAction(e, node, 'toggleCollapse')],
				[o.actionCopySelector, node => this.handleAction(e, node, 'copy')],
				[o.actionUncopySelector, node => this.handleAction(e, node, 'uncopy')],
				[o.actionInsertSelector, node => this.handleAction(e, node, 'insert')],
				[o.actionCustomSelector, node => this.handleCustomAction(e, node)],
				[o.orphansAllSelector, node => this.handleOrphansAll(e, node)],
				[o.toolbarActionSelector, node => this.handleToolbar(e, node)],
			];

			for(let node = e.target; node && node !== this.root; node = node.parentNode) {
				if(node.nodeType !== 1) continue;
				for(const [selector, handler] of handlers) {
					if(!node.matches(selector)) continue;
					// like jQuery: currentTarget is the matched element
					Object.defineProperty(e, 'currentTarget', { configurable: true, get: () => node });
					handler(node);
					if(e.cancelBubble) return;
				}
			}
		}

		init() {
			this.refresh();
			if(!this.container) return false;

			this.options.containerUrl = this.container.dataset.url;
			this.fieldname = this.container.dataset.fieldname;
			this.previewLoading = this.root.dataset.previewLoading || 'page';
			this.messages = Object.assign({
				actionFailed: 'The action could not be completed.',
				expandAll: 'Expand all',
				collapseAll: 'Collapse all',
				hideUnpublished: 'Hide unpublished',
				showUnpublished: 'Show unpublished',
			}, util.parseJSON(this.root.dataset.messages, {}) || {});

			this.toolbar = this.root.querySelector(this.options.toolbarSelector);
			if(this.options.toolbarInHeader) this.moveToolbarToHeader();
			this.hideUnpublished = store.get(this.hideUnpublishedStorageKey()) === 'true';
			this.root.classList.toggle('ptn-hide-unpublished', this.hideUnpublished);

			this.initContentElements().initSortable().initAllowedTemplates();

			const signal = this.abort.signal;
			this.root.addEventListener('click', e => this.onClick(e), { signal });
			document.addEventListener('ptn:update', () => this.update(), { signal });
			if(this.previewLoading === 'hover') this.initPreviewPreload(signal);

			this.update();

			// event:create
			if(util.isFunction(this.options.create)) this.options.create.call(this);
			return true;
		}

		/**
		 * Preload the preview of a content element when the pointer rests on it
		 * @param {AbortSignal} signal
		 */
		initPreviewPreload(signal) {
			let row = null;
			let timer = null;
			this.root.addEventListener('pointerover', e => {
				const tr = e.target.closest ? e.target.closest('tr') : null;
				if(tr === row) return;
				row = tr;
				clearTimeout(timer);
				if(!tr) return;
				timer = setTimeout(() => {
					const contentElement = this.helper.getCEInstanceByElement(tr);
					if(contentElement) contentElement.loadPreview();
				}, 150);
			}, { signal });
			this.root.addEventListener('pointerleave', () => { clearTimeout(timer); row = null; }, { signal });
		}

		destroy() {
			this.destroyed = true;
			// toolbar in the header: back to the field, a new instance finds it there
			if(this.toolbar && !this.root.contains(this.toolbar)) {
				this.toolbar.classList.remove('InputfieldPageTableNextToolbarHeader');
				this.root.prepend(this.toolbar);
			}
			this.abort.abort();
			if(this.sortableCleanup) { this.sortableCleanup(); this.sortableCleanup = null; }
			instances.delete(this.root);
		}
	}

	Field.defaults = {
		containerSelector: '.InputfieldPageTableNextContainer',
		tableSelector: '.InputfieldPageTableNextContainer table',

		actionAddSelector: '.InputfieldPageTableNextAdd',
		contentElementSelector: 'table tr',
		actionUnpubSelector: '.ptn_actions_unpub',
		actionEditSelector: '.ptn_actions_edit',
		actionDeleteSelector: '.ptn_actions_delete',
		actionCopySelector: '.ptn_actions_copy',
		actionUncopySelector: '.ptn_actions_uncopy',
		actionInsertSelector: '.ptn_actions_insert',
		actionCustomSelector: '.ptn_actions_custom',
		actionToggleCollapseSelector: '.ptn_meta',
		emptymessageSelector: '.ptn_emptymessage',

		containerUrl: '',
		sortFieldSelector: '.InputfieldPageTableNextSort',
		sortHandleSelector: '.ptn_meta',
		orphansSelector: '.InputfieldPageTableNextOrphans',
		orphansAllSelector: '.InputfieldPageTableNextOrphansAll',
		toolbarSelector: '.InputfieldPageTableNextToolbar',
		toolbarInHeader: true,
		toolbarActionSelector: '[data-ptn-toolbar]',

		// events
		create: function() {},
	};

	/* ============================================================== Content element */

	class ContentElement {

		/**
		 * @param {HTMLElement} el table row
		 * @param {Field} field
		 * @param {Object} options
		 */
		constructor(el, field, options = {}) {
			this.el = el;
			this.field = field;
			this.options = Object.assign({}, ContentElement.defaults, options);
			this.id = 0;
			this.template = 0;
			this.collapsed = true;
			this.loading = false;

			instances.set(el, this);
			util.jqueryData(el, 'inputfieldPageTableNextContentElement', this);

			this.init();
		}

		// jQuery getters for backwards compatibility (undefined without jQuery)

		/** @deprecated Use the element `this.el` (table row of the content element). */
		get $context() { return window.jQuery ? window.jQuery(this.el) : undefined; }

		/** @deprecated Use the element `this.collapse`. */
		get $collapse() { return window.jQuery ? window.jQuery(this.collapse) : undefined; }

		getParent() { return this.field; }

		getHelper() {
			return {
				buildQueryData: (data = {}) => Object.assign({}, data, util.postToken()),
				collapseStorageKey: () => this.collapseStorageKey(),
			};
		}

		collapseStorageKey() { return 'ptn_collapsed_' + this.id; }

		/**
		 * Mark an action as running: pulsing icon, progress cursor, further clicks are ignored
		 * Can be used by custom actions too: this.setBusy(event.currentTarget, true)
		 * @param {Element|null} button action link
		 * @param {boolean} busy
		 */
		setBusy(button, busy) {
			if(button) {
				if(busy) button.setAttribute('aria-busy', 'true');
				else button.removeAttribute('aria-busy');
			}
			this.busyCount = Math.max(0, (this.busyCount || 0) + (busy ? 1 : -1));
			this.el.classList.toggle('ptn-busy', this.busyCount > 0);
			this.loading = this.busyCount > 0;
		}

		/**
		 * @param {Element|null} button
		 * @returns {boolean}
		 */
		isBusy(button) {
			return !!(button && button.getAttribute('aria-busy') === 'true');
		}

		/**
		 * Show the error of a failed action
		 * @param {Object|Error|null} result json answer or error
		 */
		actionFailed(result) {
			const message = result && result.message ? String(result.message) : '';
			ui.alert(message || this.field.messages.actionFailed);
		}

		/**
		 * Publish/unpublish, optimistic: the new state is shown at once and rolled back on failure
		 * @param {boolean|undefined} status true = unpublish
		 * @returns {Promise}
		 */
		actionUnpub(status) {
			const o = this.options;
			if(status === o.isUnpublished || !o.publishable) return Promise.reject();
			if(status === undefined) status = !o.isUnpublished;

			const button = this.el.querySelector(this.field.options.actionUnpubSelector);
			if(this.isBusy(button)) return Promise.reject();

			const previous = o.isUnpublished;
			o.isUnpublished = status;
			this.update();
			this.setBusy(button, true);

			return util.post(o.unpubUrl, { action: status ? 'unpub' : 'pub', id: this.id })
				.then(json => {
					if(!json || !json.success) throw json || new Error('failed');
					o.isUnpublished = json.action === 'unpub';
				})
				.catch(error => {
					o.isUnpublished = previous;
					this.actionFailed(error);
				})
				.finally(() => {
					this.setBusy(button, false);
					this.update();
				});
		}

		/**
		 * Edit in modal, reload the field on close
		 * @returns {Promise}
		 */
		actionEdit() {
			if(!this.options.editable) return Promise.reject();
			return new Promise(resolve => {
				this.field.dialog(this.options.editUrl, () => {
					this.field.reload().then(resolve, resolve);
				}, this.el.querySelector(this.field.options.actionEditSelector));
			});
		}

		/**
		 * Move to trash
		 * @param {boolean} confirm
		 * @returns {Promise}
		 */
		actionDelete(confirm = true) {
			const o = this.options;
			if(!o.deletable) return Promise.reject();

			return (confirm === false ? Promise.resolve(true) : ui.confirm(o.deleteConfirm))
				.then(confirmed => {
					if(!confirmed) return;

					const button = this.el.querySelector(this.field.options.actionDeleteSelector);
					if(this.isBusy(button)) return;
					this.setBusy(button, true);

					return util.post(o.deleteUrl, { id: this.id, action: 'trash' })
						.then(json => {
							if(!json || !json.success) throw json || new Error('failed');
							if(json.remove) {
								// uncopy deleted elements
								if(parseInt(store.get('ptn_clipboard_id'), 10) === this.id) this.field.getHelper().clipboard(null);
								o.isDeleted = true;
							}
						})
						.catch(error => this.actionFailed(error))
						.finally(() => {
							this.setBusy(button, false);
							this.update();
							this.field.update();
						});
				})
				.catch(() => { /**/ });
		}

		actionCopy() {
			if(!this.options.copyable) return Promise.reject();
			this.field.getHelper().clipboard(this);
			return Promise.resolve();
		}

		actionUncopy() {
			if(!this.options.uncopyable) return Promise.reject();
			this.field.getHelper().clipboard(null);
			return Promise.resolve();
		}

		/**
		 * Insert a clone of the copied content element
		 * @returns {Promise}
		 */
		actionInsert() {
			const o = this.options;
			if(!o.insertable) return Promise.reject();

			const button = this.el.querySelector(this.field.options.actionInsertSelector);
			if(this.isBusy(button)) return Promise.reject();

			const copyId = parseInt(store.get('ptn_clipboard_id'), 10);
			this.setBusy(button, true);

			return util.post(o.insertUrl, { action: 'clone', id: copyId, sort: 1 })
				.then(json => {
					if(json.success && json.page > 0) {
						// set id and reload content while adding to field
						this.id = json.page;
						const url = new URL(this.field.options.containerUrl, window.location.href);
						url.searchParams.append('InputfieldPageTableAdd', this.id);
						return this.field.reload(url).then(() => this.field.getHelper().clipboard(null));
					}
					throw json || new Error('failed');
				})
				.catch(error => this.actionFailed(error))
				.finally(() => this.setBusy(button, false));
		}

		/**
		 * Does the preview still need to be loaded? (field setting "Preview loading")
		 * @returns {boolean}
		 */
		get needsPreview() {
			return !!(this.preview && this.preview.hasAttribute('data-lazy') && !this.preview.hasAttribute('data-loaded') && this.id > 0);
		}

		/**
		 * Load the preview via ajax (once)
		 * @returns {Promise<void>}
		 */
		loadPreview() {
			if(!this.needsPreview) return Promise.resolve();
			if(this.previewPromise) return this.previewPromise;

			const preview = this.preview;
			const url = new URL(this.field.options.containerUrl, window.location.href);
			url.searchParams.set('ptnPreview', this.id);
			preview.setAttribute('aria-busy', 'true');

			this.previewPromise = fetch(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
				.then(r => {
					if(!r.ok) throw new Error('HTTP ' + r.status);
					return r.text();
				})
				.then(markup => {
					if(util.isFunction(preview.setContent)) preview.setContent(ui.html(markup));
					else (preview.shadowRoot || preview).innerHTML = ui.html(markup);
					preview.setAttribute('data-loaded', '');
				})
				.catch(error => {
					this.previewPromise = null;
					console.warn('PageTableNext: preview of #' + this.id + ' could not be loaded', error);
				})
				.finally(() => preview.removeAttribute('aria-busy'));

			return this.previewPromise;
		}

		actionUncollapse() { return this.actionToggleCollapse(false); }

		actionCollapse() { return this.actionToggleCollapse(true); }

		actionToggleCollapse(force = undefined) {
			this.collapsed = typeof force === 'boolean' ? force : !this.collapsed;

			// persist
			store.set(this.collapseStorageKey(), this.collapsed);
			if(!this.collapsed) setTimeout(() => window.dispatchEvent(new Event('resize')), 200);

			// open after the preview has been loaded
			if(!this.collapsed && this.needsPreview) {
				this.el.classList.add('ptn-loading');
				this.loadPreview().finally(() => {
					this.el.classList.remove('ptn-loading');
					this.update();
				});
				return this;
			}

			this.update();
			return this;
		}

		/**
		 * Update content element ui
		 * @param {boolean} immediately skip animations
		 */
		update(immediately = false) {
			const el = this.el;
			const o = this.options;
			const s = this.field.options;

			// copy state
			if(this.id > 0) {
				const copyId = parseInt(store.get('ptn_clipboard_id'), 10);
				o.copyable = copyId !== this.id;
				o.uncopyable = copyId === this.id;
			}

			// publish
			el.querySelectorAll(s.actionUnpubSelector).forEach(button => {
				util.show(button, o.publishable);
				const icon = button.querySelector('i');
				if(icon) {
					icon.classList.toggle('fa-toggle-on', !o.isUnpublished);
					icon.classList.toggle('fa-toggle-off', o.isUnpublished);
				}
			});
			el.setAttribute('data-publishable', o.publishable);
			el.setAttribute('data-isunpublished', o.isUnpublished);

			// edit
			util.showAll(el, s.actionEditSelector, o.editable);
			el.setAttribute('data-editable', o.editable);

			// delete
			util.showAll(el, s.actionDeleteSelector, o.deletable);
			if(o.isDeleted) util.slide(el, false, immediately ? 0 : 200);
			el.setAttribute('data-deletable', o.deletable);

			// collapse
			if(!this.collapsed) this.loadPreview();
			const icons = el.querySelectorAll('.ptn_label_icon');
			util.slide(this.collapse, !this.collapsed, immediately ? 0 : 180);
			util.show(icons[0], this.collapsed, 'inline-block');
			util.show(icons[1], !this.collapsed, 'inline-block');

			// copy
			util.showAll(el, s.actionCopySelector, o.copyable);
			el.setAttribute('data-copyable', o.copyable);

			// uncopy
			util.showAll(el, s.actionUncopySelector, o.uncopyable);
			el.setAttribute('data-uncopyable', o.uncopyable);

			// insert
			util.showAll(el, s.actionInsertSelector, o.insertable);
			el.setAttribute('data-insertable', o.insertable);
			util.showAll(el, s.actionCustomSelector, !o.insertable);

			// toolbar labels depend on collapse/publish state
			if(this.field && util.isFunction(this.field.updateToolbar)) this.field.updateToolbar();
		}

		init() {
			const data = this.el.dataset;
			const o = this.options;

			this.id = parseInt(data.id, 10) || 0;
			this.template = parseInt(data.template, 10) || 0;

			['editable', 'viewable', 'publishable', 'deletable', 'copyable', 'insertable', 'uncopyable'].forEach(key => {
				o[key] = util.toBool(data[key]);
			});

			o.isUnpublished = util.toBool(data.isunpublished);
			o.isHidden = util.toBool(data.ishidden);
			o.isTrash = util.toBool(data.istrash);

			o.unpubUrl = data.unpuburl || '';
			o.editUrl = data.editurl || '';
			o.deleteUrl = data.deleteurl || '';
			o.insertUrl = data.inserturl || '';
			o.deleteConfirm = data.deleteconfirm || '';

			this.collapse = this.el.querySelector(o.collapseSelector);
			this.preview = this.collapse ? this.collapse.querySelector('[data-lazy]') : null;
			this.collapsed = store.get(this.collapseStorageKey()) !== 'false';

			this.update(true);
			return this;
		}
	}

	ContentElement.defaults = {
		collapseSelector: '.ptn_collapse',

		viewable: false,
		publishable: false,
		editable: false,
		deletable: false,

		copyable: false,
		insertable: false,
		uncopyable: false,

		isUnpublished: false,
		isDeleted: false,

		unpubUrl: '',
		deleteConfirm: '',
	};

	/* ============================================================== Custom element <ptn-field> */

	class PtnField extends HTMLElement {

		connectedCallback() {
			if(this.ptn) return;
			const start = () => { if(this.isConnected && !this.ptn) this.ptn = new Field(this); };
			// the parser connects the element before its children exist
			if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
			else start();
		}

		disconnectedCallback() {
			// moved elements reconnect in the same task
			queueMicrotask(() => {
				if(this.isConnected || !this.ptn) return;
				this.ptn.destroy();
				this.ptn = null;
			});
		}
	}

	PageTableNext.Field = Field;
	PageTableNext.ContentElement = ContentElement;

	/**
	 * Get the Field or ContentElement instance of an element
	 * @param {Element} el
	 * @returns {Field|ContentElement|null}
	 */
	PageTableNext.get = el => {
		if(!el) return null;
		if(instances.has(el)) return instances.get(el);
		const row = el.closest('tr');
		if(row && instances.has(row)) return instances.get(row);
		const field = el.closest('ptn-field');
		return field ? (instances.get(field) || null) : null;
	};

	if(!customElements.get('ptn-field')) customElements.define('ptn-field', PtnField);

	/**
	 * Read only (field visibility "locked", InputfieldRenderValueMode): there is no <ptn-field>,
	 * content elements can only be opened and collapsed (previews are rendered with the page)
	 */
	document.addEventListener('click', e => {
		const meta = e.target instanceof Element ? e.target.closest('.InputfieldRenderValueMode .ptn_meta') : null;
		if(!meta || meta.closest('ptn-field')) return;
		const item = meta.closest('.ptn');
		const collapse = item ? item.querySelector('.ptn_collapse') : null;
		if(!collapse) return;
		const open = !item.classList.contains('ptn-open');
		item.classList.toggle('ptn-open', open);
		util.slide(collapse, open, 180);
		const icons = meta.querySelectorAll('.ptn_label_icon');
		util.show(icons[0], !open, 'inline-block');
		util.show(icons[1], open, 'inline-block');
		if(open) setTimeout(() => window.dispatchEvent(new Event('resize')), 200);
	});

}(window, document));
