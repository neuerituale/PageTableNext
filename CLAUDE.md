# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A ProcessWire CMS module (`nr/pagetablenext`, composer type `pw-module`) that extends core `FieldtypePageTable`/`InputfieldPageTable` into a content-element builder with an encapsulated (Shadow DOM) backend preview. The repo lives inside a local ProcessWire install at `site/modules/PageTableNext/`; the surrounding site (`../../` = `site/`) is the dev/test environment.

There is no build step, linter, or test suite. Changes are verified by loading the ProcessWire admin of the local site (`fieldtypepagetablenext.local`) and editing a page with a PageTableNext field. JS and CSS are hand-written and shipped as-is (no bundler).

## Versioning

The version is an integer (e.g. `206` = 2.0.6) and is duplicated in `getModuleInfo()` of **every** `.module` file: `PageTableNext.module`, `FieldtypePageTableNext.module`, `InputfieldPageTableNext.module`, `GraphQLFieldtypePageTable.module`, `GraphQLFieldtypePageTableNext.module`. Bump all of them together. Development happens on `dev`, releases are merged to `master`.

## Module architecture

Several modules ship in one folder and install each other:

- **`PageTableNext.module`** – autoload singular "controller". Holds no UI; registers all global hooks:
  - `Page::references` / `numReferences` – adds content-element → owner-page references (also for ProFields Table fields, see `findAdditionalReferenceFields`).
  - `ProcessPageEdit::execute` – rewrites headline/title/breadcrumbs when editing a content element (shows the first referencing page).
  - `Page::viewable`, `Page::path`, `Page::localPath`, `Page::localUrl`, `Page::localHttpUrl` – content elements "view" as `/owner/path/#s{id}` (localUrl with root url, localHttpUrl with scheme and host; local* hooks only with LanguageSupportPageNames).
  - `Pages::saved` – re-saves/invalidates cache of referencing pages.
  - `InputfieldPageTableAjax::checkAjax` (replaced, priority 200) – reimplements the core ajax handler so sorting is persisted immediately. New elements are linked here when the "add new" dialog closes (`ptnDialog=1`); never saved ones (temp status) are moved to the trash instead (`discardCancelledContentElement()`).
  - Optional `SearchEngine` integration.
  - Also provides `findAbandonedPageIds()`/`findAbandonedPages()` and `setupFieldAndTemplate()` (the "Setup Field" button in module config, `PageTableNextConfig.php`), which imports field/template definitions from `data/fields.json` and `data/templates.json` and copies `data/ptn.php` to `site/templates/fields/{fieldname}.php`.
  - `isPageTableNextContentElement()` decides whether a page is a content element; results are cached in `$isPageTableNextContentElementCache`.
- **`FieldtypePageTableNext.module`** – thin subclass of `FieldtypePageTable`; returns `InputfieldPageTableNext` and removes the `sortfields` config.
- **`InputfieldPageTableNext.module`** – renders the admin UI via overridable template files (see below). Field config adds `pathToTemplates` (subfolder of `site/templates/fields/` where content-element render files live) and `respectedTags` (template tags used to group the "Add New" buttons).
- **`GraphQLFieldtypePageTable(.Next).module` + `ContentElementType.php`** – optional ProcessGraphQL support. Exposes `id`, `type` (PascalCase template name) and `render`. `render` prefers `{template}.graphql.php` over `{template}.php` in the field's template path.

## Rendering pipeline (backend)

`InputfieldPageTableNext::___render()` → `templates/ptn.php` (wrapper, place for custom JS) → `___renderField()` → `___renderTable()` → `templates/ptn-table.php` (list + per-item data attributes) → one `templates/ptn-content.php` per element, which outputs a `<ptn-content>` custom element whose `<template>` content is attached to a Shadow DOM and includes `content.css`. The actual element markup comes from `___renderValueWrapper()` → `site/templates/fields/{pathToTemplates}/{template-name}.php` (same file used for the frontend via `$page->render->fieldname`).

Every file in `templates/` can be overridden by placing a same-named file in `site/templates/PageTableNext/` – resolution is done by `getFileLocation()`/`getTemplateFilePath()`. Each PHP template carries a revision tag `@ptn-template N` in its docblock (`getTemplateRevision()`, missing tag = 1): **raise it when a change requires site-level copies to follow** (new variables, markup the JS/CSS depends on); copies with a lower revision are listed as outdated in the module config (`PageTableNextConfig::buildTemplateOverridesField()`) and warned about in `PageTableNext::___upgrade()`. Prefer adding hookable extension points over growing the templates: `getContentElementActions()` (header actions, rendered by `renderContentElementActions()`), `getPreviewStylesheets()`, `PageTableNext::getContentElementTitle(Postfix)()`, JS event `ptn:preview-loaded` (dispatched by `PtnContent::loaded()` for every attached preview). `UPGRADE-OVERRIDES.md` is the guide for agents that upgrade a project's old overrides – keep it in sync when hooks, revisions or template variables change. Keep that lookup in mind when changing template variable names (`$page`, `$value`, `$ptn`), since site-level overrides depend on them.

Preview loading (field setting `previewLoading`: `hover` default, `open`, `page`; `InputfieldPageTableNext::getPreviewLoading()`, always `page` in renderValueMode): in lazy modes `ptn-content.php` prints an empty `<ptn-content data-lazy>`, the JS requests `containerUrl&ptnPreview=<id>`; `PageTableNext::hookInputfieldPageTableAjaxCheckAjax` answers with `InputfieldPageTableNext::renderPreview()` (`templates/ptn-preview.php`) only for items in the page's field value (404 otherwise) and exits before the add/sort logic.

## Frontend JS (`InputfieldPageTableNext.js`)

Vanilla JS, no jQuery dependency (classic script, no build step). Must work in AdminThemeUikit (incl. the Konkat "Default" theme) and AdminThemeBridge:
- `<ptn-field>` custom element (wrapper rendered in `InputfieldPageTableNext::___renderField()`) creates a `PageTableNext.Field` on connect – this is the init path, also for ajax-loaded fields.
- `PageTableNext.Field` – the list: sorting, clipboard (copy/paste via `sessionStorage` keys `ptn_clipboard_*`, paste only if the template is allowed in the target field; paste uses the `clone` action), modal editing, reloading the container via `data-url`. Click handling is delegated in `onClick()` and mimics jQuery delegation (`e.currentTarget` = matched element, `stopPropagation` stops ancestors).
- `PageTableNext.ContentElement` – one row: `actionEdit`, `actionDelete`, `actionCopy`, `actionUncopy`, `actionInsert`, `actionUnpub`, `actionToggleCollapse` (state in sessionStorage).
- `PageTableNext.ui` – the only place that talks to the admin theme: `Bridge.dialog/sortable/confirm` when `window.Bridge` exists, otherwise `pwModalWindow`, jQuery UI sortable, `ProcessWire.confirm/alert`. HTML for `innerHTML` goes through `ui.html()` (Bridge enforces Trusted Types).

Custom actions are registered on `PageTableNext.actions` (`$.InputfieldPageTableNextContentElementCustomActions` and `$.InputfieldPageTableNextCustomAction` stay as aliases when jQuery is loaded; instances keep `$context` getters and are stored in `jQuery.data` for BC) – public API documented in the README, keep it stable. Server endpoints are ProcessWire's own `ProcessPageList` JSON actions (`admin/page/?action=trash|clone|pub|unpub&id=…&render=json`), wired via `data-unpuburl`/`data-deleteurl`/`data-inserturl` in `ptn-table.php`.

Theming: `InputfieldPageTableNext.css` defines `--ptn-*` tokens with a fallback chain Bridge (`--pw-surface`, `--pw-text` …) → Konkat (`--pw-blocks-background`, `--pw-text-color` …) → literal. Don't hardcode colors (dark mode). Icons are Font Awesome (`<i class="fa …">`), not `uk-icon`, because Bridge only partly emulates UIkit icons.

AdminThemeBridge: `InputfieldPageTableNext` implements `BridgeComponent` (interface declared conditionally at the top of the module file, so the theme is not required). `getBridgeComponent()` returns tag `ptn-field` and module `InputfieldPageTableNext.js` – Bridge imports that file as ES module when field markup arrives via ajax, so the JS must stay valid as classic script *and* as module, and guards against running twice (`PageTableNext.Field` check, `window.PtnContent` export). `bridgeCheckInlineScripts()` calls `$adminTheme->needLegacy()` when a customized `ptn.php` contains inline jQuery. Bridge decides "native" by exact class name, so subclasses of the Inputfield are legacy unless they implement the interface themselves.

Markup classes are `InputfieldPageTableNext*` (Container, Add, Buttons, Sort, Delete, Orphans), never the core `InputfieldPageTable*` ones: AdminThemeBridge's native PageTable code binds a document-level capture click listener by those core class names and would hijack PTN's buttons. Only the request parameters `InputfieldPageTableField/Add/Sort` (read by the core ajax handler and `hookInputfieldPageTableAjaxCheckAjax`) and the hidden inputs' `name` attributes (read by core `processInput()`) keep the core names.

## Conventions

- PHP namespace `ProcessWire`, tabs for indentation, copyright header on each file.
- Methods meant to be hookable use the ProcessWire `___method` prefix and are listed in the class `@method` docblock; preserve that when adding public behavior.
- Minimum requirements: ProcessWire ≥ 3.0.179, PHP ≥ 7.4 – don't use newer PHP syntax.
- Translations: strings via `__()` / `$this->_()`; German translation in `languages/de.csv`.
- Admin markup uses UIkit classes (AdminThemeUikit).
