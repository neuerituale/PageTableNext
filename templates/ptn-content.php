<?php

/**
 * COPYRIGHT NOTICE
 * Copyright (c) 2025 Neue Rituale GbR
 * @author NR <code@neuerituale.com>
 * @license MIT
 */

namespace ProcessWire;

/**
 * Header (title, actions) and preview container of a content element.
 *
 * @ptn-template 2
 * Revision of this file: a copy in /site/templates/PageTableNext/ with a lower (or no) revision is reported
 * as outdated in the module settings and after updates. Merge the changes, then raise the revision in your copy.
 *
 * Before copying this file, check whether a hook is enough:
 * - PageTableNext::getContentElementTitle / getContentElementTitlePostfix: label and additional info
 * - InputfieldPageTableNext::getContentElementActions: add, remove or reorder actions
 * - InputfieldPageTableNext::getPreviewStylesheets: stylesheets of the preview
 * - JS event "ptn:preview-loaded": init scripts (e.g. Alpine) in the shadow root of the preview
 *
 * @global Page $value
 * @global Page $page
 * @global User $user
 * @global InputfieldPageTableNext $ptn
 * @global bool $lazy load the preview when the content element is opened
 *
 * @global Modules $modules
 * @global WireDateTime $datetime
 * @global Config $config
 */
$value->of(true);

/** @var PageTableNext $pageTableNext */
$pageTableNext = $modules->get('PageTableNext');

?>
<div class="ptn">
	<div class="ptn_meta">

		<!-- Toggle (open/collapse) -->
		<span class="ptn_toggle" aria-hidden="true">
			<i class="ptn_label_icon fa fa-fw fa-angle-right"></i>
			<i class="ptn_label_icon fa fa-fw fa-angle-down"></i>
		</span>

		<div class="ptn_label">
			<?= $pageTableNext->getContentElementTitle($value, true); ?>
			<!-- add your own code here ... -->
		</div>

		<?= $pageTableNext->getContentElementTitlePostfix($value, true); ?>

		<div class="ptn_actions">
			<?php // add, remove or reorder actions with a hook: InputfieldPageTableNext::getContentElementActions ?>
			<?= $ptn->renderContentElementActions($value); ?>
		</div>
	</div>
	<div class="ptn_collapse" style="display: none">
		<?php if(!empty($lazy)) : ?>
			<!-- loaded when opened (field setting "Preview loading"), see ptn-preview.php -->
			<ptn-content data-lazy></ptn-content>
		<?php else : ?>
			<ptn-content>
				<template id="content"><?= $ptn->renderPreview($value); ?></template>
			</ptn-content>
		<?php endif; ?>
	</div>

</div>