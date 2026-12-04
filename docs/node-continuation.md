# Node continuation and branching (0.1.42)

The node plus button opens a composer for continuing or branching. By default, a server-verified latest terminal turn resumes its existing thread and sends turn/start to the same ID. Earlier turns create a fork. The explicit branch checkbox always creates a fork; edit-prompt initially enables it. The old /forks API remains an explicit fork operation for compatibility; the new UI uses POST /api/threads/:id/messages.

The service scans every turn page to verify the anchor, rejects unfinished/missing turns, protects against duplicate submissions within the same plugin process and rechecks the latest turn after resume. Locked or externally changed threads surface errors without fallback forks. The native protocol does not provide a cross-application compare-and-append transaction, so the recheck is not a global atomic guarantee.

Existing thread IDs, transcripts, parent relationships and canvas annotations are not migrated or removed. Existing excess chats therefore remain visible in Desktop. The change prevents unnecessary future chats; it does not automatically turn an existing large history into four stored chats.

Verification: 30 Node tests and six UI smoke suites. An isolated four-path model remained at four threads after twenty tail replies, while historical/forced forks retained original history. Tests cover pagination, invalid anchors, concurrency, model/skill/image inputs, endpoint validation and browser mode selection. No real learning turn was generated to test this change. Installed UI resource verification does not substitute for a live Desktop conversation acceptance test.
