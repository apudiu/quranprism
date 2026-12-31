package notify

// The words of emails and of the page behind "stop these emails". Drafts, apart from English:
// docs/i18n-review.md. {name} is who did it.

type mailWords struct {
	subject, text, button string
	kind                  string // what the emails of this type say, as a title
}

type common struct {
	somebody       string // for a name of which nothing is left
	stop, settings string // the small print of an email

	ask, inbox, button string // the page: before
	done, again        string // and after
	goneTitle, gone    string
}

var typeWords = map[string]map[string]mailWords{
	"playlist_shared_to_you": {
		"en":      {"{name} shared a playlist with you", "{name} shared a playlist with you. You can listen to it now.", "Open the playlist", "A playlist was shared with you"},
		"fr":      {"{name} a partagé une liste d’écoute avec vous", "{name} a partagé une liste d’écoute avec vous. Vous pouvez l’écouter dès maintenant.", "Ouvrir la liste d’écoute", "Une liste d’écoute a été partagée avec vous"},
		"zh-Hans": {"{name} 与您分享了播放列表", "{name} 与您分享了一个播放列表，您现在就可以收听。", "打开播放列表", "有人与您分享了播放列表"},
		"fa":      {"{name} یک فهرست پخش با شما هم‌رسانی کرد", "{name} یک فهرست پخش با شما هم‌رسانی کرده است. اکنون می‌توانید به آن گوش دهید.", "باز کردن فهرست پخش", "یک فهرست پخش با شما هم‌رسانی شد"},
		"bn":      {"{name} আপনার সঙ্গে একটি প্লেলিস্ট শেয়ার করেছেন", "{name} আপনার সঙ্গে একটি প্লেলিস্ট শেয়ার করেছেন। এখনই শুনতে পারেন।", "প্লেলিস্ট খুলুন", "আপনার সঙ্গে একটি প্লেলিস্ট শেয়ার করা হয়েছে"},
	},
	"playlist_reciter_unavailable": {
		"en":      {"A playlist of yours needs another reciter", "A reciter in one of your playlists is no longer available. The other languages still play. Open the playlist to choose another reciter.", "Open the playlist", "A reciter in your playlist is no longer available"},
		"fr":      {"Une de vos listes d’écoute a besoin d’un autre récitateur", "Un récitateur de l’une de vos listes d’écoute n’est plus disponible. Les autres langues restent audibles. Ouvrez la liste pour choisir un autre récitateur.", "Ouvrir la liste d’écoute", "Un récitateur de votre liste d’écoute n’est plus disponible"},
		"zh-Hans": {"您的一个播放列表需要更换诵读者", "您的一个播放列表中有一位诵读者已不可用，其他语言仍可播放。请打开播放列表，选择另一位诵读者。", "打开播放列表", "您的播放列表中有诵读者已不可用"},
		"fa":      {"یکی از فهرست‌های پخش شما به قاری دیگری نیاز دارد", "یکی از قاریان در فهرست پخش شما دیگر در دسترس نیست. زبان‌های دیگر همچنان پخش می‌شوند. برای انتخاب قاری دیگر فهرست پخش را باز کنید.", "باز کردن فهرست پخش", "یکی از قاریان فهرست پخش شما دیگر در دسترس نیست"},
		"bn":      {"আপনার একটি প্লেলিস্টে অন্য ক্বারী দরকার", "আপনার একটি প্লেলিস্টের একজন ক্বারীর তিলাওয়াত আর পাওয়া যাচ্ছে না। অন্য ভাষাগুলো আগের মতোই চলবে। অন্য ক্বারী বেছে নিতে প্লেলিস্টটি খুলুন।", "প্লেলিস্ট খুলুন", "আপনার প্লেলিস্টের একজন ক্বারীর তিলাওয়াত আর পাওয়া যাচ্ছে না"},
	},
	"public_link_disabled": {
		"en":      {"The public link to a playlist of yours was turned off", "We turned off the public link to one of your playlists. Your notifications say why. The playlist itself is still yours.", "See the reason", "The public link to your playlist was turned off"},
		"fr":      {"Le lien public d’une de vos listes d’écoute a été désactivé", "Nous avons désactivé le lien public de l’une de vos listes d’écoute. La raison se trouve dans vos notifications. La liste reste à vous.", "Voir la raison", "Le lien public de votre liste d’écoute a été désactivé"},
		"zh-Hans": {"您的一个播放列表的公开链接已被停用", "我们停用了您的一个播放列表的公开链接，原因请见您的通知。播放列表仍归您所有。", "查看原因", "您的播放列表的公开链接已被停用"},
		"fa":      {"پیوند عمومی یکی از فهرست‌های پخش شما غیرفعال شد", "پیوند عمومی یکی از فهرست‌های پخش شما را غیرفعال کردیم. دلیل آن در اعلان‌های شما آمده است. خود فهرست همچنان برای شماست.", "دیدن دلیل", "پیوند عمومی فهرست پخش شما غیرفعال شد"},
		"bn":      {"আপনার একটি প্লেলিস্টের পাবলিক লিংক বন্ধ করা হয়েছে", "আমরা আপনার একটি প্লেলিস্টের পাবলিক লিংক বন্ধ করেছি। কারণটি আপনার নোটিফিকেশনে আছে। প্লেলিস্টটি আপনারই থাকছে।", "কারণ দেখুন", "আপনার প্লেলিস্টের পাবলিক লিংক বন্ধ করা হয়েছে"},
	},
}

var commonWords = map[string]common{
	"en": {
		somebody: "Somebody", stop: "Stop emails of this kind", settings: "Choose which emails you get",
		ask: "Stop these emails?", inbox: "You will still find it in your notifications on the website.", button: "Stop these emails",
		done: "You will get no more of these emails.", again: "You can switch them on again in the settings.",
		goneTitle: "This link does not work any more", gone: "Sign in and open the settings to choose which emails you get.",
	},
	"fr": {
		somebody: "Quelqu’un", stop: "Ne plus recevoir ce type d’e-mail", settings: "Choisir les e-mails que vous recevez",
		ask: "Ne plus recevoir ces e-mails ?", inbox: "Vous les retrouverez toujours dans vos notifications sur le site.", button: "Ne plus recevoir ces e-mails",
		done: "Vous ne recevrez plus ces e-mails.", again: "Vous pouvez les réactiver dans les réglages.",
		goneTitle: "Ce lien ne fonctionne plus", gone: "Connectez-vous et ouvrez les réglages pour choisir les e-mails que vous recevez.",
	},
	"zh-Hans": {
		somebody: "有人", stop: "不再接收此类邮件", settings: "选择您要接收的邮件",
		ask: "不再接收这些邮件？", inbox: "您仍可在网站的通知中看到相关内容。", button: "不再接收",
		done: "您将不再收到这些邮件。", again: "您可以在设置中重新开启。",
		goneTitle: "此链接已失效", gone: "请登录并打开设置，选择您要接收的邮件。",
	},
	"fa": {
		somebody: "کسی", stop: "دیگر این گونه ایمیل‌ها را نفرستید", settings: "انتخاب ایمیل‌هایی که دریافت می‌کنید",
		ask: "دیگر این ایمیل‌ها فرستاده نشود؟", inbox: "همچنان آن را در اعلان‌های خود در وب‌سایت می‌بینید.", button: "دیگر نفرستید",
		done: "دیگر این ایمیل‌ها را دریافت نخواهید کرد.", again: "می‌توانید آن را در تنظیمات دوباره روشن کنید.",
		goneTitle: "این پیوند دیگر کار نمی‌کند", gone: "برای انتخاب ایمیل‌هایی که دریافت می‌کنید، وارد حساب خود شوید و تنظیمات را باز کنید.",
	},
	"bn": {
		somebody: "একজন", stop: "এ ধরনের ইমেইল আর পাঠাবেন না", settings: "কোন ইমেইল পাবেন তা বেছে নিন",
		ask: "এই ইমেইলগুলো বন্ধ করবেন?", inbox: "ওয়েবসাইটে আপনার নোটিফিকেশনে এগুলো আগের মতোই পাবেন।", button: "ইমেইল বন্ধ করুন",
		done: "আপনি এ ধরনের ইমেইল আর পাবেন না।", again: "সেটিংস থেকে আবার চালু করতে পারবেন।",
		goneTitle: "এই লিংকটি আর কাজ করে না", gone: "কোন ইমেইল পাবেন তা বেছে নিতে সাইন ইন করে সেটিংস খুলুন।",
	},
}
