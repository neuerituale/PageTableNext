<?php

/**
 * COPYRIGHT NOTICE
 * Copyright (c) 2025 Neue Rituale GbR
 * @author NR <code@neuerituale.com>
 * @license MIT
 */

namespace ProcessWire;

/**
 * Backend preview of a content element, rendered into the shadow DOM of <ptn-content>.
 * Rendered with the page or loaded via ajax when the content element is opened.
 * Copy this file to /site/templates/PageTableNext/ptn-preview.php to customize it.
 * Stylesheets: hook InputfieldPageTableNext::getPreviewStylesheets instead of copying this file.
 *
 * @ptn-template 1
 * Revision of this file: a copy with a lower (or no) revision is reported as outdated (module settings, updates).
 *
 * @global Page $value content element
 * @global Page $page page with the PageTableNext field
 * @global InputfieldPageTableNext $ptn
 * @global Sanitizer $sanitizer
 */

?>
<?php foreach($ptn->getPreviewStylesheets($value) as $stylesheet) : ?>
<link rel="stylesheet" href="<?= $sanitizer->entities($stylesheet); ?>">
<?php endforeach; ?>
<div class="backend" data-of="<?= $value->of(); ?>">
	<?= $ptn->renderValueWrapper($page, $value); ?>
</div>
