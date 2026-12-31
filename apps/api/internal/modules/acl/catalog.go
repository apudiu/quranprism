package acl

// PermissionCatalog is the full set of resource:action atoms the
// application enforces today. Names are lowercase; multi-word resources
// use snake_case. Keep alphabetised by subject.
//
// New perms land here in the PR that introduces the endpoint enforcing
// them — we never seed perms without a corresponding RequirePermission
// somewhere, because an unenforced perm is dead weight.
//
// The seed upserts every entry on every boot. Removing one here will
// NOT delete it from Postgres (would risk dangling group_permission
// rows); for that, write an explicit migration.
//
// Default behaviour is open: routes without RequirePermission are
// reachable by any authenticated user. Only restricted operations
// carry a perm. Ownership remains a service/data-layer concern.
var PermissionCatalog = []Permission{
	{Name: "audio_file:upload", Subject: "audio_file", Action: "upload", Description: "Upload the files of a Reciter"},
	{Name: "audio_file:view", Subject: "audio_file", Action: "view", Description: "See what is there of a Reciter, and listen to it"},

	{Name: "audit_log:view", Subject: "audit_log", Action: "view", Description: "Read audit log entries"},

	{Name: "edition:import_text", Subject: "edition", Action: "import_text", Description: "Import the text of an Edition, answer what is unclear in it, and get the original file"},
	{Name: "edition:publish", Subject: "edition", Action: "publish", Description: "Publish an Edition or its text, show it in the demo, withdraw a text"},

	{Name: "group:create", Subject: "group", Action: "create", Description: "Create a new group"},
	{Name: "group:delete", Subject: "group", Action: "delete", Description: "Delete a group"},
	{Name: "group:update", Subject: "group", Action: "update", Description: "Update a group (name/description, member list, permission set)"},
	{Name: "group:view", Subject: "group", Action: "view", Description: "List or view a group's details"},

	{Name: "language:create", Subject: "language", Action: "create", Description: "Add a Language"},
	{Name: "language:disable", Subject: "language", Action: "disable", Description: "Take a Language out of lists and new choices, or put it back"},
	{Name: "language:update", Subject: "language", Action: "update", Description: "Change the names and the direction of a Language"},
	{Name: "language:view", Subject: "language", Action: "view", Description: "List Languages, also disabled ones"},

	{Name: "permission:view", Subject: "permission", Action: "view", Description: "List or view permission catalog entries"},

	{Name: "reciter:create", Subject: "reciter", Action: "create", Description: "Add Reciters"},
	{Name: "reciter:disable", Subject: "reciter", Action: "disable", Description: "Take Reciters out, or put them back"},
	{Name: "reciter:publish", Subject: "reciter", Action: "publish", Description: "Publish Reciters and their Surahs, show them in a demo, or withdraw them"},
	{Name: "reciter:update", Subject: "reciter", Action: "update", Description: "Change Reciters and what they read, write down who listened to a Surah"},
	{Name: "reciter:view", Subject: "reciter", Action: "view", Description: "List or view Reciters, their voice confirmations and listening checks"},

	{Name: "source:create", Subject: "source", Action: "create", Description: "Propose a Source"},
	{Name: "source:purge", Subject: "source", Action: "purge", Description: "Delete the texts and recordings of a Source for good"},
	{Name: "source:update", Subject: "source", Action: "update", Description: "Change and decide about Sources, write down their permissions, read the documents, block countries"},
	{Name: "source:view", Subject: "source", Action: "view", Description: "List or view Sources, their permissions and country blocks"},

	{Name: "translator:create", Subject: "translator", Action: "create", Description: "Add Translators and Editions"},
	{Name: "translator:disable", Subject: "translator", Action: "disable", Description: "Take Translators and Editions out, or put them back"},
	{Name: "translator:update", Subject: "translator", Action: "update", Description: "Change Translators and Editions"},
	{Name: "translator:view", Subject: "translator", Action: "view", Description: "List or view Translators and Editions"},

	{Name: "user:disable", Subject: "user", Action: "disable", Description: "Disable an account or enable it again"},
	{Name: "user:view", Subject: "user", Action: "view", Description: "List or view user records"},
}
