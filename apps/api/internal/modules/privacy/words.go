package privacy

// The words of these mails, and of the README in the copy of somebody's data. Drafts, apart
// from English: docs/i18n-review.md. {date} is a day in words.

type words struct {
	subject string
	before  []string
	button  string
	after   string
}

var mailWords = map[string]map[mailKind]words{
	"en": {
		leaving: {
			"Your QuranPrism account will be deleted on {date}",
			[]string{
				"We have received the request to delete your account. You are signed out on every device, and nobody else can see your account any more.",
				"On {date} we delete it with everything in it, such as your bookmarks, notes and playlists, also playlists that you share with others. After that nobody can bring it back.",
				"To keep the account, sign in before that day. This alone stops the deletion.",
			},
			"Sign in and keep the account",
			"If you still want a copy of your data, sign in, fetch it in the settings, and ask for the deletion again. If it was not you who asked for it, sign in and change your password.",
		},
		returned: {
			"Your QuranPrism account stays",
			[]string{"You have signed in, so your account will not be deleted. Everything in it is as it was."},
			"Open the settings",
			"If it was not you who signed in, change your password at once.",
		},
		copyReady: {
			"The copy of your QuranPrism data is ready",
			[]string{"The copy of your data is ready. Sign in and fetch it in the settings, until {date}. After that we delete it."},
			"Open the settings",
			"The file holds everything that we know about you. That is why this email has no link to it. If you did not ask for it, change your password.",
		},
		copyFailed: {
			"The copy of your QuranPrism data could not be made",
			[]string{"Something went wrong on our side, and we could not make the copy of your data. Please ask for it again in the settings. You can do so at once."},
			"Open the settings",
			"Nothing is lost, and your account is as it was.",
		},
		goodbye: {
			"Your QuranPrism account is deleted",
			[]string{"Your account is deleted, with everything that was in it."},
			"",
			"This is our last email to you: after it we delete your address as well. You can open a new account with it at any time, and it will be empty.",
		},
	},
	"fr": {
		leaving: {
			"Votre compte QuranPrism sera supprimé le {date}",
			[]string{
				"Nous avons reçu la demande de suppression de votre compte. Vous êtes déconnecté sur tous vos appareils, et personne d’autre ne peut plus voir votre compte.",
				"Le {date}, nous le supprimerons avec tout ce qu’il contient : vos signets, vos notes et vos listes d’écoute, y compris celles que vous partagez. Ensuite, personne ne pourra le rétablir.",
				"Pour garder votre compte, connectez-vous avant ce jour. Cela suffit pour arrêter la suppression.",
			},
			"Se connecter et garder le compte",
			"Si vous voulez encore une copie de vos données, connectez-vous, téléchargez-la dans les réglages, puis demandez de nouveau la suppression. Si la demande ne vient pas de vous, connectez-vous et changez votre mot de passe.",
		},
		returned: {
			"Votre compte QuranPrism est conservé",
			[]string{"Vous vous êtes connecté : votre compte ne sera donc pas supprimé. Tout y est comme avant."},
			"Ouvrir les réglages",
			"Si ce n’est pas vous qui vous êtes connecté, changez votre mot de passe tout de suite.",
		},
		copyReady: {
			"La copie de vos données QuranPrism est prête",
			[]string{"La copie de vos données est prête. Connectez-vous et téléchargez-la dans les réglages, jusqu’au {date}. Ensuite, nous la supprimons."},
			"Ouvrir les réglages",
			"Le fichier contient tout ce que nous savons de vous. C’est pourquoi cet e-mail n’a pas de lien vers lui. Si vous ne l’avez pas demandé, changez votre mot de passe.",
		},
		copyFailed: {
			"La copie de vos données QuranPrism n’a pas pu être faite",
			[]string{"Une erreur s’est produite chez nous et nous n’avons pas pu faire la copie de vos données. Demandez-la de nouveau dans les réglages : vous pouvez le faire tout de suite."},
			"Ouvrir les réglages",
			"Rien n’est perdu, et votre compte est comme avant.",
		},
		goodbye: {
			"Votre compte QuranPrism est supprimé",
			[]string{"Votre compte est supprimé, avec tout ce qu’il contenait."},
			"",
			"C’est notre dernier e-mail : après lui, nous supprimons aussi votre adresse. Vous pouvez ouvrir un nouveau compte avec elle à tout moment ; il sera vide.",
		},
	},
	"zh-Hans": {
		leaving: {
			"您的 QuranPrism 账号将于 {date} 删除",
			[]string{
				"我们已收到删除您账号的请求。您已在所有设备上退出登录，其他人也不再能看到您的账号。",
				"我们将在 {date} 删除账号及其中的全部内容，包括您的书签、笔记和播放列表，也包括您与他人分享的播放列表。此后任何人都无法恢复。",
				"如果想保留账号，请在这一天之前登录。只要登录，删除就会取消。",
			},
			"登录并保留账号",
			"如果您还需要一份您的数据，请先登录，在设置中下载，然后再次申请删除。如果不是您本人申请的，请登录并更改密码。",
		},
		returned: {
			"您的 QuranPrism 账号已保留",
			[]string{"您已登录，因此账号不会被删除。其中的一切都保持原样。"},
			"打开设置",
			"如果登录的不是您本人，请立即更改密码。",
		},
		copyReady: {
			"您的 QuranPrism 数据副本已准备好",
			[]string{"您的数据副本已准备好。请登录，在 {date} 之前到设置中下载。之后我们会将其删除。"},
			"打开设置",
			"该文件包含我们所知道的关于您的一切，因此本邮件不附带文件链接。如果不是您申请的，请更改密码。",
		},
		copyFailed: {
			"无法生成您的 QuranPrism 数据副本",
			[]string{"我们这边出了问题，未能生成您的数据副本。请在设置中重新申请，现在就可以。"},
			"打开设置",
			"没有任何内容丢失，您的账号保持原样。",
		},
		goodbye: {
			"您的 QuranPrism 账号已删除",
			[]string{"您的账号及其中的全部内容均已删除。"},
			"",
			"这是我们发给您的最后一封邮件，此后我们也会删除您的邮箱地址。您随时可以用它注册新账号，新账号将是空的。",
		},
	},
	"fa": {
		leaving: {
			"حساب QuranPrism شما در {date} حذف می‌شود",
			[]string{
				"درخواست حذف حساب شما به دست ما رسید. از همهٔ دستگاه‌ها خارج شده‌اید و دیگر هیچ‌کس حساب شما را نمی‌بیند.",
				"در {date} حساب را با هرچه در آن است حذف می‌کنیم: نشانک‌ها، یادداشت‌ها و فهرست‌های پخش، و نیز فهرست‌هایی که با دیگران هم‌رسانی کرده‌اید. پس از آن هیچ‌کس نمی‌تواند آن را بازگرداند.",
				"برای نگه داشتن حساب، پیش از آن روز وارد شوید. همین کار حذف را متوقف می‌کند.",
			},
			"ورود و نگه داشتن حساب",
			"اگر هنوز رونوشتی از داده‌های خود می‌خواهید، وارد شوید، آن را در تنظیمات دریافت کنید و دوباره درخواست حذف بدهید. اگر شما درخواست نکرده‌اید، وارد شوید و گذرواژهٔ خود را عوض کنید.",
		},
		returned: {
			"حساب QuranPrism شما می‌ماند",
			[]string{"شما وارد شدید، پس حساب شما حذف نمی‌شود. همه‌چیز همان‌طور است که بود."},
			"باز کردن تنظیمات",
			"اگر شما نبوده‌اید که وارد شده‌اید، بی‌درنگ گذرواژهٔ خود را عوض کنید.",
		},
		copyReady: {
			"رونوشت داده‌های QuranPrism شما آماده است",
			[]string{"رونوشت داده‌های شما آماده است. وارد شوید و تا {date} آن را در تنظیمات دریافت کنید. پس از آن حذفش می‌کنیم."},
			"باز کردن تنظیمات",
			"این پرونده هرچه را دربارهٔ شما می‌دانیم در خود دارد؛ برای همین این ایمیل پیوندی به آن ندارد. اگر شما درخواست نکرده‌اید، گذرواژهٔ خود را عوض کنید.",
		},
		copyFailed: {
			"رونوشت داده‌های QuranPrism شما ساخته نشد",
			[]string{"مشکلی از سوی ما پیش آمد و نتوانستیم رونوشت داده‌های شما را بسازیم. لطفاً دوباره در تنظیمات درخواست بدهید؛ همین حالا هم می‌توانید."},
			"باز کردن تنظیمات",
			"چیزی از دست نرفته و حساب شما همان‌طور است که بود.",
		},
		goodbye: {
			"حساب QuranPrism شما حذف شد",
			[]string{"حساب شما با هرچه در آن بود حذف شد."},
			"",
			"این آخرین ایمیل ما به شماست: پس از آن نشانی شما را نیز حذف می‌کنیم. هر زمان بخواهید می‌توانید با همین نشانی حساب تازه‌ای بسازید که خالی خواهد بود.",
		},
	},
	"bn": {
		leaving: {
			"আপনার QuranPrism অ্যাকাউন্ট {date} তারিখে মুছে ফেলা হবে",
			[]string{
				"আপনার অ্যাকাউন্ট মুছে ফেলার অনুরোধ আমরা পেয়েছি। আপনি সব ডিভাইস থেকে সাইন আউট হয়েছেন, আর অন্য কেউ এখন আপনার অ্যাকাউন্ট দেখতে পান না।",
				"{date} তারিখে আমরা অ্যাকাউন্টটি এর সবকিছুসহ মুছে ফেলব: আপনার বুকমার্ক, নোট ও প্লেলিস্ট, অন্যদের সঙ্গে শেয়ার করা প্লেলিস্টও। এরপর কেউ তা ফিরিয়ে আনতে পারবে না।",
				"অ্যাকাউন্টটি রাখতে চাইলে সেই দিনের আগে সাইন ইন করুন। শুধু এতেই মুছে ফেলা বন্ধ হবে।",
			},
			"সাইন ইন করে অ্যাকাউন্ট রাখুন",
			"আপনার তথ্যের একটি কপি এখনও চাইলে সাইন ইন করুন, সেটিংস থেকে তা নামিয়ে নিন, তারপর আবার মুছে ফেলার অনুরোধ করুন। অনুরোধটি আপনার না হলে সাইন ইন করে পাসওয়ার্ড বদলে ফেলুন।",
		},
		returned: {
			"আপনার QuranPrism অ্যাকাউন্ট থাকছে",
			[]string{"আপনি সাইন ইন করেছেন, তাই আপনার অ্যাকাউন্ট মুছে ফেলা হবে না। সবকিছু আগের মতোই আছে।"},
			"সেটিংস খুলুন",
			"আপনি সাইন ইন না করে থাকলে এখনই পাসওয়ার্ড বদলে ফেলুন।",
		},
		copyReady: {
			"আপনার QuranPrism তথ্যের কপি তৈরি",
			[]string{"আপনার তথ্যের কপি তৈরি হয়েছে। সাইন ইন করে {date} পর্যন্ত সেটিংস থেকে তা নামিয়ে নিতে পারবেন। এরপর আমরা তা মুছে ফেলব।"},
			"সেটিংস খুলুন",
			"আপনার সম্পর্কে আমরা যা জানি, তার সবই এই ফাইলে আছে। তাই এই ইমেইলে ফাইলটির কোনো লিংক নেই। আপনি না চেয়ে থাকলে পাসওয়ার্ড বদলে ফেলুন।",
		},
		copyFailed: {
			"আপনার QuranPrism তথ্যের কপি তৈরি করা যায়নি",
			[]string{"আমাদের দিকে একটি সমস্যা হয়েছে, তাই আপনার তথ্যের কপি তৈরি করতে পারিনি। অনুগ্রহ করে সেটিংস থেকে আবার অনুরোধ করুন। এখনই তা করতে পারেন।"},
			"সেটিংস খুলুন",
			"কিছুই হারায়নি, আপনার অ্যাকাউন্ট আগের মতোই আছে।",
		},
		goodbye: {
			"আপনার QuranPrism অ্যাকাউন্ট মুছে ফেলা হয়েছে",
			[]string{"আপনার অ্যাকাউন্ট এর সবকিছুসহ মুছে ফেলা হয়েছে।"},
			"",
			"এটি আপনাকে পাঠানো আমাদের শেষ ইমেইল: এরপর আমরা আপনার ঠিকানাও মুছে ফেলি। এই ঠিকানা দিয়ে যেকোনো সময় নতুন অ্যাকাউন্ট খুলতে পারবেন, সেটি খালি থাকবে।",
		},
	},
}

// readmeText explains the copy. parts are the names under which the modules hand out what they
// keep: whoever adds one adds its words here, in every language.
type readmeText struct {
	title, intro, password, file, other string
	parts                               map[string]string
}

var readmeWords = map[string]readmeText{
	"en": {
		title:    "Your data at QuranPrism",
		intro:    "This is everything that QuranPrism kept about you on {date}.",
		password: "Your password is not in it: we do not know it ourselves.",
		file:     "Holds all of it, in a form that people and programs can read (JSON). All times are in UTC. These are its parts:",
		other:    "Something else that we keep about you.",
		parts: map[string]string{
			"account":       "Who you are here: your name, your email address, your picture and language, and since when.",
			"sign_in":       "What you agreed to and when, on which devices you signed in, attempts to sign in with your address, and a new address that is not confirmed yet.",
			"groups":        "The groups you belong to if you work on QuranPrism. For everybody else this is empty.",
			"bookmarks":     "Your bookmarks with their notes, and your categories.",
			"notifications": "What we have told you, and which emails you want.",
			"data_requests": "When you asked for a copy like this one.",
		},
	},
	"fr": {
		title:    "Vos données chez QuranPrism",
		intro:    "Voici tout ce que QuranPrism conservait à votre sujet le {date}.",
		password: "Votre mot de passe n’y est pas : nous ne le connaissons pas nous-mêmes.",
		file:     "Contient tout, sous une forme lisible par les personnes et les programmes (JSON). Toutes les heures sont en UTC. Voici ses parties :",
		other:    "Autre chose que nous conservons à votre sujet.",
		parts: map[string]string{
			"account":       "Qui vous êtes ici : votre nom, votre adresse e-mail, votre image et votre langue, et depuis quand.",
			"sign_in":       "Ce que vous avez accepté et quand, sur quels appareils vous vous êtes connecté, les tentatives de connexion avec votre adresse, et une nouvelle adresse pas encore confirmée.",
			"groups":        "Les groupes dont vous faites partie si vous travaillez pour QuranPrism. Pour toute autre personne, c’est vide.",
			"bookmarks":     "Vos signets avec leurs notes, et vos catégories.",
			"notifications": "Ce que nous vous avons annoncé, et les e-mails que vous souhaitez.",
			"data_requests": "Quand vous avez demandé une copie comme celle-ci.",
		},
	},
	"zh-Hans": {
		title:    "您在 QuranPrism 的数据",
		intro:    "这是 QuranPrism 在 {date} 保存的关于您的全部内容。",
		password: "其中没有您的密码：我们自己也不知道。",
		file:     "包含全部内容，人和程序都能读取（JSON）。所有时间均为 UTC。各部分如下：",
		other:    "我们保存的关于您的其他内容。",
		parts: map[string]string{
			"account":       "您在这里的身份：姓名、邮箱地址、头像、语言，以及注册时间。",
			"sign_in":       "您同意过的内容和时间、您登录过的设备、用您的地址尝试登录的记录，以及尚未确认的新地址。",
			"groups":        "如果您参与 QuranPrism 的工作，这里是您所属的组。对其他人则为空。",
			"bookmarks":     "您的书签及笔记，以及您的分类。",
			"notifications": "我们通知过您的内容，以及您希望收到哪些邮件。",
			"data_requests": "您何时申请过这样的副本。",
		},
	},
	"fa": {
		title:    "داده‌های شما در QuranPrism",
		intro:    "این همهٔ چیزی است که QuranPrism در {date} دربارهٔ شما نگه می‌داشت.",
		password: "گذرواژهٔ شما در آن نیست: خود ما هم آن را نمی‌دانیم.",
		file:     "همه را در خود دارد، به شکلی که انسان و برنامه هر دو می‌توانند بخوانند (JSON). همهٔ زمان‌ها به وقت UTC است. بخش‌های آن:",
		other:    "چیز دیگری که دربارهٔ شما نگه می‌داریم.",
		parts: map[string]string{
			"account":       "شما در اینجا که هستید: نام، نشانی ایمیل، تصویر و زبان شما، و از چه زمانی.",
			"sign_in":       "با چه چیزی و کی موافقت کرده‌اید، با کدام دستگاه‌ها وارد شده‌اید، تلاش‌ها برای ورود با نشانی شما، و نشانی تازه‌ای که هنوز تأیید نشده است.",
			"groups":        "گروه‌هایی که عضو آن‌ها هستید، اگر برای QuranPrism کار می‌کنید. برای دیگران خالی است.",
			"bookmarks":     "نشانک‌های شما با یادداشت‌هایشان، و دسته‌های شما.",
			"notifications": "آنچه به شما خبر داده‌ایم، و اینکه کدام ایمیل‌ها را می‌خواهید.",
			"data_requests": "کی رونوشتی مانند این درخواست کرده‌اید.",
		},
	},
	"bn": {
		title:    "QuranPrism-এ আপনার তথ্য",
		intro:    "{date} তারিখে QuranPrism আপনার সম্পর্কে যা রেখেছিল, তার সবই এখানে আছে।",
		password: "আপনার পাসওয়ার্ড এতে নেই: আমরা নিজেরাও তা জানি না।",
		file:     "এতে সবকিছু আছে, এমনভাবে যাতে মানুষ ও প্রোগ্রাম দুই-ই পড়তে পারে (JSON)। সব সময় UTC অনুযায়ী। এর অংশগুলো হলো:",
		other:    "আপনার সম্পর্কে আমরা আরও যা রাখি।",
		parts: map[string]string{
			"account":       "এখানে আপনার পরিচয়: নাম, ইমেইল ঠিকানা, ছবি ও ভাষা, আর কবে থেকে।",
			"sign_in":       "আপনি কীসে কখন সম্মতি দিয়েছেন, কোন ডিভাইসে সাইন ইন করেছেন, আপনার ঠিকানা দিয়ে সাইন ইনের চেষ্টা, আর এখনও নিশ্চিত না হওয়া নতুন ঠিকানা।",
			"groups":        "আপনি QuranPrism-এ কাজ করলে যেসব দলে আছেন। অন্য সবার জন্য এটি খালি।",
			"bookmarks":     "আপনার বুকমার্ক ও সেগুলোর নোট, আর আপনার বিভাগগুলো।",
			"notifications": "আমরা আপনাকে যা জানিয়েছি, আর আপনি কোন ইমেইলগুলো চান।",
			"data_requests": "এ রকম কপি আপনি কখন চেয়েছিলেন।",
		},
	},
}
