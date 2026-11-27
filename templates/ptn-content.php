<?php

/**
 * COPYRIGHT NOTICE
 * Copyright (c) 2025 Neue Rituale GbR
 * @author NR <code@neuerituale.com>
 * @license MIT
 */

namespace ProcessWire;

/**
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
$adminUrl = $this->wire('config')->urls->admin . 'page/';
$value->of(true);

/** @var PageTableNext $pageTableNext */
$pageTableNext = $modules->get('PageTableNext');

?>
<div class="ptn">
	<div class="ptn_meta">

		<i class="ptn_drag fa fa-fw fa-arrows" aria-hidden="true"></i>

		<div class="ptn_label">
			<?= $pageTableNext->getContentElementTitle($value, true); ?>
			<!-- add your own code here ... -->
		</div>

		<?= $pageTableNext->getContentElementTitlePostfix($value, true); ?>

		<div class="ptn_actions">

			<!-- Toggle (open/collapse) -->
			<span class="ptn_toggle" aria-hidden="true">
				<i class="ptn_label_icon fa fa-fw fa-angle-right"></i>
				<i class="ptn_label_icon fa fa-fw fa-angle-down"></i>
			</span>

			<!-- Publish -->
			<?php if($value->publishable) :
				$publishStateIcon = $value->isUnpublished() ? 'fa-toggle-off' : 'fa-toggle-on';
				?>
				<a
					class="ptn_action ptn_actions_unpub"
					href="#"
					title="<?= __('Public/Unpublish'); ?>"
				><i class="fa fa-fw <?= $publishStateIcon; ?>"></i></a>
			<?php endif;?>

			<?php if($modules->isInstalled('ProcessPageClone') && $user->hasPermission('page-clone', $value)) : ?>
				<a
					class="ptn_action ptn_actions_copy"
					href="#"
					title="<?= __('Copy'); ?>"
				><i class="fa fa-fw fa-copy"></i></a>
				<a
					class="ptn_action ptn_actions_insert"
					style="display: none"
					href="#"
					title="<?= __('Insert copy'); ?>"
				><i class="fa fa-fw fa-check"></i></a>
				<a
					class="ptn_action ptn_actions_uncopy"
					href="#"
					title="<?= __('Abort copy'); ?>"
				><i class="fa fa-fw fa-ban"></i></a>
			<?php endif; ?>

			<!-- Edit -->
			<?php if($value->editable) : ?>
				<a
					class="ptn_action ptn_actions_edit"
					href="<?= $value->editUrl(); ?>"
					title="<?= __('Edit'); ?>"
				><i class="fa fa-fw fa-pencil"></i></a>
			<?php endif; ?>

			<!-- Delete -->
			<?php if($value->deletable) : ?>
				<a
					class="ptn_action ptn_actions_delete"
					href="#"
					title="<?= __('Delete'); ?>"
				><i class="fa fa-fw fa-trash"></i></a>
			<?php endif; ?>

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