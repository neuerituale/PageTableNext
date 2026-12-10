<?php

/**
 * COPYRIGHT NOTICE
 * Copyright (c) 2025 Neue Rituale GbR
 * @author NR <code@neuerituale.com>
 * @license MIT
 */

namespace ProcessWire;

class PageTableNextConfig extends ModuleConfig
{

	/**
	 * @return array
	 */
	public function getDefaults(): array {
		return [];
	}


	/**
	 * @return InputfieldWrapper
	 * @throws WireException
	 * @throws WirePermissionException
	 * @throws \Exception
	 */
	public function getInputfields() : InputfieldWrapper {

		/** @var JqueryCore $jquery */
		$modules = wire()->modules;
		$jquery = $modules->get('JqueryCore');
		$jquery->use('iframe-resizer');

		$fielnameSanitizer = 'fieldName,filename';

		/** @var PageTableNext $pageTableNext */
		$pageTableNext = $this->modules->get(str_replace('Config', '', $this->className));
		if(!($pageTableNext instanceof PageTableNext)) throw new \Exception('Module PageTableNext not found');

		// Run
		if($this->input->post('setup_field_and_template') && $this->session->CSRF()->validate()) {
			if($this->sanitizer->validate( $this->input->post('newFieldName'), $fielnameSanitizer )) {
				$pageTableNext->setupFieldAndTemplate( $this->input->post('newFieldName') );
			} else {
				$this->error($this->_('Invalid field name, remove whitespace and special characters.'));
			}
		}

		if($this->input->post('_ptn_trash_abandoned') && $this->session->CSRF()->validate()) {
			$this->processTrashAbandoned($pageTableNext);
		}

		$inputfields = parent::getInputfields();

		/** @var InputfieldFieldset $fieldset */
		$fieldset = $this->modules->get('InputfieldFieldset');
		$fieldset->label = $this->_('Add new field and template');
		$fieldset->description = $this->_("The setup creates the following: a PageTableNext field, the template for the folder page, the folder page and copies the render file for the field to the appropriate folder (usually /site/templates/fields/). If you want to use a different field name than the default, enter it in the input field. You can also use the setup to create more PageTableNext fields. The existing folder page will also be linked to this field.");
		$inputfields->add($fieldset);

		$fieldset->add([
			'type' => 'Text',
			'name' => 'newFieldName',
			'label' => $this->_('Fieldname'),
			'notes' => $this->_('Please check if the file /site/templates/fields/[fieldname].php already exists.'),
			'value' => $this->input->post('newFieldName', $fielnameSanitizer, 'ptn'),
			'collapsed' => Inputfield::collapsedNever,
			'themeBorder' => 'none',
			'headerClass' => $this->isUikitTheme() ? 'uk-padding-remove-top' : '',
			'wrapAttributes' => [
				'class' => '',
				'style' => 'background: transparent!important'
			]
		]);

		/** @var InputfieldSubmit */
		$fieldset->add([
			'type' => 'Submit',
			'name' => 'setup_field_and_template',
			'value' => $this->_('Add new field'),
			'secondary' => true,
		]);

		$inputfields->add($this->buildTemplateOverridesField());

		$inputfields->add($this->buildAbandonedFieldset($pageTableNext));

		return $inputfields;
	}

	/**
	 * Is AdminThemeUikit the current admin theme?
	 *
	 * It shows fields with themeBorder "none" without a border, there the margin of the description above is
	 * enough. Other themes (AdminThemeBridge) draw a border and need the regular padding.
	 *
	 * @return bool
	 */
	protected function isUikitTheme(): bool {
		$adminTheme = $this->wire()->adminTheme;
		return $adminTheme && $adminTheme->className() === 'AdminThemeUikit';
	}

	/**
	 * Move the abandoned pages to the trash and reload the module settings
	 *
	 * @param PageTableNext $pageTableNext
	 * @throws WireException
	 */
	protected function processTrashAbandoned(PageTableNext $pageTableNext): void {
		$session = $this->wire()->session;
		$input = $this->wire()->input;

		if($input->post('_ptn_trash_abandoned_confirm')) {
			$result = $pageTableNext->trashAbandonedPages();
			$session->message(sprintf($this->_('%d abandoned pages moved to the trash.'), $result['trashed']));
			if($result['failed']) $session->error(sprintf($this->_('%d pages could not be moved to the trash, see log "page-table-next".'), $result['failed']));
			$remaining = $result['remaining'] - $result['failed'];
			if($remaining > 0) $session->warning(sprintf($this->_('%d abandoned pages remain, run it again.'), $remaining));
		} else {
			$session->error($this->_('Please confirm that you want to move the abandoned pages to the trash.'));
		}

		// redirect, so that reloading the page does not submit the form again
		$session->location($input->url(true));
	}

	/**
	 * Section "Find abandoned data": one block with the list, one to move the pages to the trash
	 *
	 * The content is only built for the AJAX request that opens the section. Searching for abandoned pages
	 * is not needed to show or save the module settings.
	 *
	 * @param PageTableNext $pageTableNext
	 * @return InputfieldFieldset
	 * @throws WireException
	 */
	protected function buildAbandonedFieldset(PageTableNext $pageTableNext): InputfieldFieldset {
		$modules = $this->wire()->modules;
		$id = 'ptn_abandoned';

		/** @var InputfieldFieldset $fieldset */
		$fieldset = $modules->get('InputfieldFieldset');
		$fieldset->attr('id', $id);
		$fieldset->label = $this->_('Find abandoned data');
		$fieldset->icon = 'search';
		$fieldset->collapsed = Inputfield::collapsedYesAjax;

		if(!$this->wire()->config->ajax || $this->wire()->input->get('renderInputfieldAjax') !== $id) return $fieldset;

		/** @var InputfieldMarkup $list */
		$list = $modules->get('InputfieldMarkup');
		$list->label = $this->_('Abandoned pages');
		$list->icon = 'chain-broken';
		$fieldset->add($list);

		try {
			$abandonedIds = $pageTableNext->findAbandonedPageIds();
		} catch(\Exception $e) {
			$list->value = "<p class='uk-text-danger'>" . $this->wire()->sanitizer->entities($e->getMessage()) . '</p>';
			return $fieldset;
		}

		if(!count($abandonedIds)) {
			$list->value = "<p class='description'>" . $this->_('No abandoned pages found') . '</p>';
			return $fieldset;
		}

		$list->label .= ' (' . count($abandonedIds) . ')';
		$list->description = $this->_('These pages are no longer linked to a PageTableNext field. Open an entry to link it to a page again.');
		$list->value = $this->renderAbandonedLister($abandonedIds);

		$fieldset->add($this->buildTrashFieldset($pageTableNext, count($abandonedIds)));

		return $fieldset;
	}

	/**
	 * Block to move the abandoned pages to the trash
	 *
	 * Names start with "_": ProcessModule does not save these fields in the module config
	 *
	 * @param PageTableNext $pageTableNext
	 * @param int $numAbandoned
	 * @return InputfieldFieldset
	 * @throws WireException
	 */
	protected function buildTrashFieldset(PageTableNext $pageTableNext, int $numAbandoned): InputfieldFieldset {
		$numTrashable = count($pageTableNext->findTrashableAbandonedPageIds());
		$numKept = $numAbandoned - $numTrashable;

		/** @var InputfieldFieldset $fieldset */
		$fieldset = $this->wire()->modules->get('InputfieldFieldset');
		$fieldset->label = $this->_('Move abandoned pages to the trash');
		$fieldset->icon = 'trash-o';
		$fieldset->description = $this->_('The pages can be restored from the trash. Content elements nested in an abandoned page are moved along.');

		$notes = [];
		if($numKept > 0) $notes[] = sprintf(
			$this->_('%d pages modified within the last 24 hours are kept: a new content element is linked to its page only when its edit window is closed.'),
			$numKept
		);
		if($numTrashable > PageTableNext::trashLimit) $notes[] = sprintf(
			$this->_('At most %d pages are moved per run.'),
			PageTableNext::trashLimit
		);

		if(!$numTrashable) {
			$fieldset->add([
				'type' => 'Markup',
				'value' => "<p class='description'>" . $this->_('There are currently no pages to move.') . '</p>',
				'notes' => implode("\n", $notes),
			]);
			return $fieldset;
		}

		$fieldset->add([
			'type' => 'Checkbox',
			'name' => '_ptn_trash_abandoned_confirm',
			'label' => sprintf($this->_('Yes, move %d abandoned pages to the trash'), min($numTrashable, PageTableNext::trashLimit)),
			'notes' => implode("\n", $notes),
			'themeBorder' => 'none',
			'contentClass' => $this->isUikitTheme() ? 'uk-padding-remove-top' : '',
		]);

		$fieldset->add([
			'type' => 'Submit',
			'name' => '_ptn_trash_abandoned',
			'value' => $this->_('Move to trash'),
			'icon' => 'trash-o',
			'secondary' => true,
		]);

		return $fieldset;
	}

	/**
	 * List the abandoned pages with a Lister in an iframe
	 *
	 * @param array $ids
	 * @return string
	 * @throws WireException
	 */
	protected function renderAbandonedLister(array $ids): string {
		$this->wire()->modules->includeModule('ProcessPageLister');

		$url = ProcessPageLister::addSessionBookmark('ptn_abandoned_pages', [
			'initSelector' => 'id=' . implode('|', $ids),
			'defaultSelector' => 'include=all',
			'columns' => ['title', 'template', 'parent', 'modified', 'modified_users_id', 'created'],
			'toggles' => ['noButtons'],
			'viewMode' => ProcessPageLister::windowModeBlank,
			'editMode' => ProcessPageLister::windowModeBlank,
			'editOption' => 0,
		]);
		$url = $this->wire()->sanitizer->entities($url . '&modal=inline&minimal=1');

		// CSP nonce of the admin theme (AdminThemeBridge)
		$adminTheme = $this->wire()->adminTheme;
		$nonce = $adminTheme && method_exists($adminTheme, 'nonceAttr') ? $adminTheme->nonceAttr() : '';

		return "
			<iframe id='PageTableNextConfigPageLister' scrolling='no' style='display:block; width:100%; border:none;' src='$url'></iframe>
			<script$nonce>
				// fit the (same origin) iframe to its content, no jQuery/iframe-resizer needed
				(function(frame) {
					if(!frame) return;
					function observe() {
						var doc = frame.contentDocument;
						if(!doc || !doc.body) return;
						// page spacing and background of the admin theme are only useful on a full page,
						// the selector is debug output of the Lister. Constructed stylesheet: not blocked by a CSP
						var sheet = new frame.contentWindow.CSSStyleSheet();
						sheet.replaceSync(
							'html, body { background: transparent !important; }' +
							'body, #main, #content, #pw-content-body { margin: 0 !important; padding: 0 !important; max-width: none !important; }' +
							'#pw-content-head, #ProcessListerSelector { display: none !important; }' +
							'.lister_headline { margin-top: 0 !important; }' +
							'#ProcessListerTable .pw-table-responsive { margin-bottom: 0 !important; padding-bottom: 20px !important; }' +
							'#ProcessListerTable table { margin-bottom: 0 !important; }'
						);
						doc.adoptedStyleSheets = [sheet];
						// unlike scrollHeight the box height also gets smaller than the current iframe height, rounded up to not cut off borders
						var fit = function() { frame.style.height = Math.ceil(doc.documentElement.getBoundingClientRect().height) + 'px'; };
						fit();
						if(window.ResizeObserver) new ResizeObserver(fit).observe(doc.body);
					}
					frame.addEventListener('load', observe);
					if(frame.contentDocument && frame.contentDocument.readyState === 'complete' && frame.contentDocument.URL !== 'about:blank') observe();
				})(document.getElementById('PageTableNextConfigPageLister'));
			</script>
		";
	}

	/**
	 * Overview of the template overrides in /site/templates/PageTableNext/ and their revision
	 *
	 * @return InputfieldMarkup
	 */
	protected function buildTemplateOverridesField(): InputfieldMarkup {
		$modules = $this->wire()->modules;
		$sanitizer = $this->wire()->sanitizer;

		/** @var InputfieldPageTableNext $inputfieldPtn */
		$inputfieldPtn = $modules->get('InputfieldPageTableNext');
		$overrides = $inputfieldPtn->getTemplateOverrides();
		$outdated = array_filter($overrides, function($override) { return $override['outdated']; });

		/** @var InputfieldMarkup $field */
		$field = $modules->get('InputfieldMarkup');
		$field->label = $this->_('Template overrides');
		$field->icon = count($outdated) ? 'warning' : 'files-o';
		$field->collapsed = count($outdated) ? Inputfield::collapsedNo : Inputfield::collapsedYes;
		$field->description = $this->_('Files in /site/templates/PageTableNext/ replace the files of the module. Each file has a revision ("@ptn-template" in its docblock); a copy with a lower revision misses changes of the module. Merge the changes and raise the revision in your copy.');
		$field->notes = $this->_('Often a hook is enough and nothing has to be copied: PageTableNext::getContentElementTitle / getContentElementTitlePostfix (label and additional info), InputfieldPageTableNext::getContentElementActions (actions), InputfieldPageTableNext::getPreviewStylesheets (stylesheets of the preview), JS event "ptn:preview-loaded" (scripts in the preview). See the README.');

		if(!count($overrides)) {
			$field->value = '<p class="description">' . $this->_('No template files are overridden.') . '</p>';
			return $field;
		}

		$rows = '';
		foreach($overrides as $override) {
			$status = $override['outdated']
				? "<span class='uk-text-warning'><i class='fa fa-fw fa-warning'></i> " . $this->_('outdated') . '</span>'
				: "<span class='uk-text-success'><i class='fa fa-fw fa-check'></i> " . $this->_('up to date') . '</span>';
			$rows .= '<tr>'
				. '<td><code>' . $sanitizer->entities($override['file']) . '</code></td>'
				. '<td>' . (int) $override['revision'] . ' / ' . (int) $override['moduleRevision'] . '</td>'
				. "<td>$status</td>"
				. '</tr>';
		}

		$out = '';
		if(count($outdated)) $out .= "<div class='uk-alert uk-alert-warning' uk-alert><p>"
			. $this->_('Some overridden template files are outdated. Compare them with the files in /site/modules/PageTableNext/templates/.')
			. '</p></div>';

		$out .= "<table class='uk-table uk-table-small uk-table-divider AdminDataTable'>"
			. '<thead><tr><th>' . $this->_('File') . '</th><th>' . $this->_('Revision (copy / module)') . '</th><th>' . $this->_('Status') . '</th></tr></thead>'
			. "<tbody>$rows</tbody></table>";

		$field->value = $out;
		return $field;
	}
}
