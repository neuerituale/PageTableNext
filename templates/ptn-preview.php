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
 *
 * @global Page $value content element
 * @global Page $page page with the PageTableNext field
 * @global InputfieldPageTableNext $ptn
 */

$cssFilePath = $ptn->getFileLocation('content.css', 'paths');
$cssFileUrl = $ptn->getFileLocation('content.css', 'urls') . '?modified=' . filemtime($cssFilePath);

?>
<link rel="stylesheet" href="<?= $cssFileUrl; ?>">
<div class="backend" data-of="<?= $value->of(); ?>">
	<?= $ptn->renderValueWrapper($page, $value); ?>
</div>
