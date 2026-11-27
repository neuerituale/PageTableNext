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
			'headerClass' => 'uk-padding-remove-top',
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

		/** @var InputfieldMarkup $field */
		$field = $modules->get('InputfieldMarkup');
		$field->label = $this->_('Find abandoned data');
		$field->collapsed = Inputfield::collapsedYesAjax;
		$field->markupFunction = function($inputfield) use($modules) {

			/** @var PageTableNext $ptn */
			$ptn = $modules->get('PageTableNext');
			try { $abandonedPages = $ptn->findAbandonedPageIds(); }
			catch(\Exception $e) { return "<p uk-alert class='uk-alert-danger uk-margin-small-top'>".$e->getMessage()."</p>"; }

			if(!count($abandonedPages)) {
				$label = $this->_('No abandoned pages found');
				return "<p class='description uk-margin-top'>$label</p>";
			}

			// bookmarks for Lister
			/** @var Inputfield $inputfield */
			wire()->modules->includeModule('ProcessPageLister');
			$windowMode = ProcessPageLister::windowModeBlank;

			$bookmark = array(
				'initSelector' => 'id=' . implode('|', $abandonedPages),
				'defaultSelector' => "include=all",
				'columns' => array('title', 'template', 'parent', 'modified', 'modified_users_id', 'created'),
				'toggles' => array('noButtons'),
				'viewMode' => $windowMode,
				'editMode' => $windowMode,
				'editOption' => 0,
			);
			$id = "ptn_abandoned_pages";
			$url = ProcessPageLister::addSessionBookmark($id, $bookmark) . '&modal=inline&minimal=1';
			$description = $this->_('These pages are no longer linked to a PageTableNext field.');

			// CSP nonce of the admin theme (AdminThemeBridge)
			$adminTheme = $this->wire()->adminTheme;
			$nonce = $adminTheme && method_exists($adminTheme, 'nonceAttr') ? $adminTheme->nonceAttr() : '';

			return "
				<div class='description'>$description</div>
				<iframe id='PageTableNextConfigPageLister' scrolling='no' style='width:100%; border: none;' src='$url'></iframe>
				<script$nonce>
					// fit the (same origin) iframe to its content, no jQuery/iframe-resizer needed
					(function(frame) {
						if(!frame) return;
						function observe() {
							var doc = frame.contentDocument;
							if(!doc || !doc.body) return;
							var fit = function() { frame.style.height = doc.documentElement.scrollHeight + 'px'; };
							fit();
							if(window.ResizeObserver) new ResizeObserver(fit).observe(doc.body);
						}
						frame.addEventListener('load', observe);
						if(frame.contentDocument && frame.contentDocument.readyState === 'complete' && frame.contentDocument.URL !== 'about:blank') observe();
					})(document.getElementById('PageTableNextConfigPageLister'));
				</script>
			";
		};
		$field->icon = 'search';
		$inputfields->add($field);

		return $inputfields;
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
