# Upgrading old template overrides (guide for AI agents)

This guide is for an AI coding agent that is asked to update a project's PageTableNext template overrides
(`/site/templates/PageTableNext/*.php`) after the module was updated to 2.1.0 or newer. Read it completely
before changing files. Work in the project, not in the module: never edit `/site/modules/PageTableNext/`.

## Background

Files in `/site/templates/PageTableNext/` replace the module's files in `/site/modules/PageTableNext/templates/`.
Projects usually copied `ptn-content.php` to change one small thing (preview stylesheet, Alpine, an info in the
header, an action) and then missed every later change of the module (chevron, Font Awesome icons, lazy loading,
toolbar, edit link …). Since 2.1.0 these customizations are hooks, so the copy can usually be **deleted**.

Each module template has a revision tag in its docblock, e.g. `@ptn-template 2`. A copy with a lower revision or
without the tag (= revision 1) is outdated. `Modules > Configure > PageTableNext > Template overrides` lists all
copies with their status; `InputfieldPageTableNext::getTemplateOverrides()` returns the same as array.

Current revisions: `ptn.php` 1, `ptn-table.php` 1, `ptn-content.php` 2, `ptn-preview.php` 1. Always check the
module's files for the current values.

## Step 1: Check preconditions

1. Module version ≥ 210 (`'version' => 210` in `getModuleInfo()` of `/site/modules/PageTableNext/PageTableNext.module`).
   The hooks below don't exist in older versions; a template calling them would break the admin.
2. Note the project's git status. Don't stage, commit or `git rm` anything unless the user asks: the index may
   contain the user's own staged work. Delete files with `rm`, not `git rm`.
3. Find the overrides: `ls site/templates/PageTableNext/`. Also check `git log` of these files for the reason
   of a customization.

## Step 2: Find the customizations

Compare each override with the module file of the same name. Old copies differ in many lines that are **not**
customizations, just an old module version. Ignore these old patterns (the current module renders them itself):

- `uk-icon="icon: chevron-right"` / `chevron-down` spans with class `ptn_label_icon` inside `.ptn_label`
  (now a `.ptn_toggle` with Font Awesome angles before the label)
- action links with `uk-icon-button uk-icon` and `uk-icon="icon: …"` (now Font Awesome, rendered by
  `$ptn->renderContentElementActions($value)`)
- `ptn_meta uk-flex uk-flex-middle`, `ptn_actions uk-margin-auto-left`
- the edit link with `href="#"` (now `$value->editUrl()`)
- the preview inside `ptn-content.php` (`<template id="content">` with `$ptn->renderValueWrapper()`): now in
  `ptn-preview.php`, lazy loaded with `<ptn-content data-lazy>` when `$lazy` is set
- `$adminUrl = …` (unused)

Everything else is a real customization. List them before changing anything.

## Step 3: Replace customizations with hooks

Put PHP hooks into `/site/ready.php` (or an existing site module, if the project keeps its hooks there).
Hooks in `ready.php` also apply to the ajax responses of the field (lazy previews, list reloads) since 2.1.0.

| Customization in the old copy | Replacement |
|---|---|
| Other stylesheet in the preview (`<link href="…dist/main.css">`) | Hook `InputfieldPageTableNext::getPreviewStylesheets` (or a `content.css` file/symlink in `/site/templates/PageTableNext/`) |
| Own custom element extending `PtnContent` (e.g. `<koerber-content>`) to init Alpine or other scripts | JS event `ptn:preview-loaded` in `ptn.php`, see below; drop the custom element |
| Additional markup in the header (status, dates, scheduled actions …) | Hook `PageTableNext::getContentElementTitlePostfix` (rendered after the label) |
| Changed label | Hook `PageTableNext::getContentElementTitle` |
| Added, removed or reordered actions | Hook `InputfieldPageTableNext::getContentElementActions` |
| `try/catch` around `renderValueWrapper()` | Nothing: the module catches errors of content element templates itself |
| `x-data="{}"` on `.ptn` | Nothing: the preview is in a shadow DOM, an `x-data` outside doesn't reach it |
| Classes/attributes on the `.backend` wrapper of the preview | Keep an override of `ptn-preview.php` only (copy the current module file, change the wrapper) |
| Anything else that changes the markup of the row | Keep an override, see step 5 |

### Preview stylesheet

```php
$wire->addHookAfter('InputfieldPageTableNext::getPreviewStylesheets', function(HookEvent $event) {
	$config = $event->wire()->config;
	$file = 'dist/main.css';
	$path = $config->paths->assets . $file;
	$event->return = [$config->urls->assets . $file . (is_file($path) ? '?modified=' . filemtime($path) : '')];
});
```
Return several URLs to load more stylesheets; `array_merge($event->return, [...])` keeps the default `content.css`.
The hook gets the content element as `$event->arguments(0)`, the field is `$event->object->hasField`.

### Info in the header

```php
$wire->addHookAfter('PageTableNext::getContentElementTitlePostfix', function(HookEvent $event) {
	/** @var Page $contentElement */
	$contentElement = $event->arguments(0);
	$formatted = (bool) $event->arguments(1); // false: plain text (e.g. delete confirmation)
	$text = '…'; // move the logic of the old copy here
	if(!$formatted) { $event->return .= $text; return; }
	$event->return .= "<span class='my_info'>" . $event->wire()->sanitizer->entities($text) . '</span>';
});
```
Append to `$event->return`, don't replace it (other hooks may add something too). Keep the class names of the
old markup, the project's admin CSS may style them. Escape values that were output unescaped before.

### Actions

```php
$wire->addHookAfter('InputfieldPageTableNext::getContentElementActions', function(HookEvent $event) {
	$actions = $event->return; // unpub, copy, insert, uncopy, edit, delete (only those the user may use)
	$actions['myaction'] = [
		'icon' => 'bolt', // Font Awesome name without "fa-"
		'title' => __('My action'),
		'custom' => ['name' => 'myaction', 'params' => $event->arguments(0)->id],
		'visibility' => 'hover', // optional
	];
	$event->return = $actions;
});
```
The JS part (`PageTableNext.actions.actionMyaction = function(params, event) { … }`) stays in `ptn.php`.

### Alpine (or other scripts) in the previews

Replace a custom element like `class MyContent extends PtnContent { … Alpine.initTree(this.shadowRoot) … }` by
this script in `ptn.php`. It covers previews rendered with the page (attached before the script runs), lazy
loaded previews, and Alpine loading after the field:

```html
<?= $value; ?>
<script>
	(function() {
		const initialized = new WeakSet();
		const init = root => {
			if(!root || initialized.has(root) || !root.childNodes.length) return;
			const run = () => {
				if(initialized.has(root)) return;
				initialized.add(root);
				Alpine.initTree(root);
				setTimeout(() => window.dispatchEvent(new Event('resize')), 400);
			};
			if(window.Alpine) run();
			else document.addEventListener('alpine:init', run, { once: true });
		};
		document.addEventListener('ptn:preview-loaded', e => init(e.target.shadowRoot));
		document.querySelectorAll('ptn-content').forEach(el => init(el.shadowRoot));
	})();
</script>
<script type="module" src="<?= $config->urls->assets; ?>dist/main.js"></script>
```
Keep the project's own script tags of the old `ptn.php`. Add the revision tag to the docblock of `ptn.php`
(`@ptn-template 1`, see the module's `templates/ptn.php`), otherwise it is reported as outdated after its next change.

## Step 4: Delete the obsolete copies

Delete `ptn-content.php` (and other copies) when all their customizations are hooks now. Keep `ptn.php` if it
loads scripts. A `content.css` in the folder is a stylesheet, not a template; leave it unless the hook replaces it.

## Step 5: Copies that have to stay

If a customization can't be a hook, copy the **current** module file again, re-apply only the customization,
and set `@ptn-template` to the revision of the module file. Don't patch the old copy. Keep the variables
`$page`, `$value`, `$ptn`, `$lazy` and the class names the JS relies on (`ptn_meta`, `ptn_toggle`,
`ptn_label_icon`, `ptn_actions`, `ptn_collapse`, `ptn_actions_*`).

## Step 6: Translations

Texts of the old copy were translated in the textdomain of the copy
(`site/assets/files/{language id}/site--templates--pagetablenext--ptn-content-php.json`). After deleting the copy,
the action titles and toolbar labels come from the module's textdomains. If the project has no translations for
them (check `site--modules--pagetablenext--inputfieldpagetablenext-module.json`), import the module's
`languages/de.csv` in `Setup > Languages > {language} > Import`, or ask the user. Strings moved from the copy into
`ready.php` hooks get the textdomain of `ready.php`; re-translate them if they were translated before.

## Step 7: Verify

1. `php -l` on every changed PHP file.
2. Module settings: `Template overrides` shows no outdated file.
3. Edit a page with the field in the admin (ask the user to log in if needed) and check in the browser:
   - open a content element: the preview loads; in the shadow root of `<ptn-content>` the `<link>` points to the
     stylesheet of the hook and its `sheet` has rules
   - Alpine components in the preview are initialized (`el._x_dataStack` is set on `[x-data]` elements)
   - the header info appears for an element that has one
   - actions have translated titles and work; the toolbar (expand/collapse all, unpublished) works
   - no errors in the browser console
4. Report what was replaced by which hook, what was deleted, and what is left uncommitted.
