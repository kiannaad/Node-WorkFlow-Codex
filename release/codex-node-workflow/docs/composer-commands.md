# Composer suggestions (0.1.41)

Type `/` to search available skills, or `@` for installed enabled plugins and skills. Filter by name, display label or description. Use arrow keys, Enter/Tab or a click to insert a reference; Escape or clicking elsewhere dismisses the list. The list scrolls independently. Ctrl/Cmd+Enter still sends the message, and composition events from input methods do not trigger shortcut selection.

Green tokens are recognized skills; blue tokens are recognized plugins. The status indicates that a reference will be included, not that execution has already succeeded. Unknown names stay plain text. Desktop interface actions such as usage/settings/status are not exposed as executable commands in this workbench.

Catalogs come from native workspace-scoped skills/list and plugin/list and are cached for 30 seconds. Disabled/uninstalled plugins and disabled skills are excluded. Duplicate skill names follow the first native listing. For identical skill/plugin names, `/name` selects the skill and `@name` selects the plugin.

The server resolves names itself and adds native skill or mention items to turn/start, without accepting arbitrary paths from the browser. Resolution occurs before root/fork creation; failures do not leave an empty chat. Normal messages avoid catalog lookups. Existing localImage and file attachment handling remains intact.

Validation: 24 Node tests, five UI smoke suites, types/build/package checks and a real native catalog discovery probe. GUI checks use mocked catalogs and do not demonstrate model execution or permissions approval. Desktop and browser share the input component.
