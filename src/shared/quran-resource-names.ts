/**
 * Arabic names of the Quran catalogue's resources. The catalogue gives its titles in English and they stay as they are
 * in storage; an Arabic interface shows these. Reciters follow mp3quran.net's Arabic list, translators QuranEnc's, and
 * the books their own Arabic titles. A resource that is not listed keeps the title it came with.
 */
const NAMES = `
quran-script/312|رسم حفص لمجمع الملك فهد — كلمة كلمة
quran-script/qpc-warsh-script-wbw|رسم ورش — كلمة كلمة
quran-script/qpc-warsh-script-ayah|رسم ورش — آية آية
quran-script/48|رسم «ديجيتال خط» الإصدار الثاني — كلمة كلمة
quran-script/52|رسم نستعليق لمجمع الملك فهد — كلمة كلمة
quran-script/83|الرسم الإملائي — آية آية
quran-script/47|رموز مصحف الإصدار الرابع (بالتجويد) — كلمة كلمة
quran-script/84|الرسم الإملائي المبسط — آية آية
quran-script/566|رسم «ديجيتال خط» الهندي الباكستاني — آية آية
quran-script/54|الرسم الإملائي — كلمة كلمة
quran-script/565|رسم «ديجيتال خط» الهندي الباكستاني — كلمة كلمة
quran-script/60|الرسم الإملائي المبسط
quran-script/58|رسم حفص لمجمع الملك فهد — بالتجويد
quran-script/61|رموز مصحف المجمع الإصدار الثاني — كلمة كلمة
quran-script/53|الرسم العثماني المبسط
quran-script/59|رسم نستعليق الهندي الباكستاني — كلمة كلمة
quran-script/49|صور سوداء — كلمة كلمة
quran-script/56|الرسم العثماني
quran-script/50|صور التجويد (القديمة)
quran-script/80|رموز مصحف المجمع الإصدار الثاني — آية آية
quran-script/87|رسم حفص بالتجويد لمجمع الملك فهد
quran-script/81|رموز مصحف المجمع الإصدار الأول — آية آية
quran-script/82|الرسم العثماني المبسط
quran-script/85|رسم «ديجيتال خط» الإصدار الثاني — آية آية
quran-script/88|الرسم العثماني
quran-script/90|الرسم الهندي الباكستاني
quran-script/89|رسم نستعليق الهندي الباكستاني — آية آية
quran-script/55|الرسم الهندي الباكستاني
quran-script/57|رموز مصحف المجمع الإصدار الأول — كلمة كلمة
quran-script/86|رسم حفص لمجمع الملك فهد — آية آية
translation/193|صحيح إنترناشونال
translation/92|الترجمة الإنجليزية كلمة كلمة
translation/100|الترجمة الإنغوشية كلمة كلمة
translation/120|الترجمة التشيكية
translation/121|محمد محسن خان
translation/122|د. محمد محمود غالي
translation/123|شاكر
translation/124|عبد الله يوسف علي
translation/125|الترجمة الأذرية
translation/126|الترجمة الإسبانية (كورتيس)
translation/127|الترجمة الفنلندية
translation/128|الترجمة الهوساوية (أبو بكر جومي)
translation/129|الترجمة الكورية
translation/130|الترجمة المليبارية (عبد الحميد وكنهي)
translation/131|الترجمة المارانية
translation/132|الترجمة النرويجية
translation/133|يوزف بيلافسكي
translation/134|الترجمة البرتغالية (سمير)
translation/135|جورج غريغوري
translation/136|الترجمة الروسية (إلمير كولييف)
translation/137|الترجمة الألبانية
translation/138|كنوت برنستروم
translation/139|علي محسن البرواني
translation/140|مؤسسة جان ترست
translation/141|الترجمة التترية
translation/142|محمد صادق محمد يوسف (بالحروف اللاتينية)
translation/143|الترجمة الصينية المبسطة — ما جيان
translation/144|برهان محمد أمين
translation/145|الترجمة الإنجليزية (بكثال)
translation/146|الترجمة الطاجيكية
translation/147|علي خان موساييف
translation/148|الترجمة التركية (رئاسة الشؤون الدينية)
translation/149|وزارة الأوقاف المصرية
translation/150|أبو عادل
translation/151|محمد كاراكونو وفانيداس إلايافور
translation/152|محمد عيسى غارسيا
translation/153|المفتي محمد تقي العثماني
translation/154|محمد عبد الحليم
translation/155|الترجمة الألبانية
translation/156|محمد محمدوف
translation/157|مسلم شاهين
translation/158|جمعية أهل الحديث المركزية بنيبال
translation/159|محمد مكين
translation/160|غالي أبابور أباغونا
translation/161|شعبان بريتش
translation/163|أبو بكر محمود جومي
translation/164|زكريا عبد السلام
translation/165|رفيق الإسلام حبيب الرحمن
translation/166|عزيز الحق العمري
translation/167|أبو رحيمة ميكائيل أيكوييني
translation/168|محمد صادق محمد يوسف
translation/169|دار الإسلام (IslamHouse.com)
translation/170|بسيم كوركوت
translation/171|جمعية تطوير المجتمع الإسلامي الكمبودي
translation/172|عبد الحميد الباقوي
translation/173|مجمع الملك فهد لطباعة المصحف الشريف
translation/174|مؤسسة المنتدى الإسلامي
translation/175|خواجه ميروف وخواجه مير
translation/176|مؤسسة المنتدى الإسلامي
translation/177|محمد صالح باموكي
translation/178|سفيان سيريغار
translation/179|فاضل سليمان، ترجمة «بريدجز»
translation/180|شيخ الهند محمود الحسن (مع تفسير عثماني)
translation/181|حمزة روبرتو بيكاردو
translation/182|في ظلال القرآن
translation/183|بيان القرآن
translation/184|تيسير القرآن
translation/185|روائع البيان
translation/186|الشيخ مجيب الرحمن
translation/187|معارف القرآن
translation/188|حسين تاجي كله داري
translation/189|ريوتشي ميتا
translation/190|محمد ميهانوفيتش
translation/191|فرنك بوبنهايم ونديم إلياس
translation/192|تفهيم القرآن — أبو الأعلى المودودي
translation/194|شركة سابق
translation/195|مركز رواد الترجمة
translation/196|مركز دار السلام
translation/197|أبو رضا محمد بن أحمد
translation/198|عثمان الشريف
translation/199|مركز دار السلام
translation/200|د. أبو بكر محمد زكريا
translation/201|مركز دار السلام
translation/202|سعيد ساتو
translation/203|د. ميخائيلو يعقوبوفيتش
translation/204|حامد تشوي
translation/205|حسن عبد الكريم
translation/206|مركز رواد الترجمة
translation/207|مركز رواد الترجمة
translation/208|خليفة ألطاي
translation/209|عبد الحميد حيدر وكنهي محمد
translation/210|عبد الرحيم بن محمد
translation/211|رابيلا العمري
translation/212|مركز رواد الترجمة
translation/213|محمد شفيع أنصاري
translation/214|عمر شريف بن عبد السلام
translation/215|جمعية المعاهد والجامعات
translation/216|د. عبد الله محمد أبو بكر والشيخ ناصر خميس
translation/217|المؤسسة الإفريقية للتنمية
translation/218|فتح محمد جالندهري
translation/219|ملك فارس عبد السلام
translation/220|رمضان آث منصور
translation/221|تسفيتان تيوفانوف
translation/222|تاج محمود أمروتي
translation/223|مركز نور إنترناشونال
translation/224|وزارة الشؤون الدينية الإندونيسية
translation/225|علاء الدين منصور
translation/226|مكتب رئيس جمهورية المالديف
translation/227|محمد حميد الله
translation/228|حلمي نصر
translation/229|فتح المجيد
translation/231|محمود محمد عبده
translation/232|الترجمة التايلندية (مجمع الملك فهد)
translation/233|ألماليلي حمدي يازر
translation/234|محمد صادق ومحمد الثاني حبيب
translation/235|الترجمة الكنادية
translation/269|محمد سرور
translation/270|الترجمة المورية — مركز رواد الترجمة
translation/271|محمد نوري عثمانوف
translation/272|الترجمة الكيروندية — يوسف غهيتي
translation/273|بيان الفرقان (القرآن بالكشميرية)
translation/274|غوردي سيميونوفيتش سابلوكوف
translation/275|حسن الفاتح قريب الله
translation/276|عبد الماجد الدريابادي
translation/277|محمد أسد
translation/278|آرثر جون أربري
translation/279|الترجمة الليتوانية
translation/280|أبو بكر إبراهيم علي (باكوروبه)
translation/281|أبو الأعلى المودودي (الأردية بالحروف اللاتينية)
translation/282|وحيد الدين خان
translation/284|وحيد الدين خان
translation/285|الشيخ هارون إسماعيل
translation/286|عبد الحميد سيليكا
translation/287|بابا مامادي جاني
translation/288|سليمان كانتي
translation/289|مجموعة من علماء مقدونيا
translation/290|عبد الله حسن يعقوب
translation/291|المولوي محمد أنور بدخشاني
translation/292|عبد الله باسمية
translation/293|الرابطة الإسلامية والثقافية
translation/294|الترجمة البلغارية
translation/295|رشيد معاش
translation/296|جمعية مسلمي رواندا
translation/297|مركز دار السلام
translation/298|مركز رواد الترجمة
translation/299|مركز دار السلام
translation/300|د. توماس بالنتاين إيرفينغ
translation/301|محمد تقي الدين الهلالي ومحمد محسن خان
translation/302|تفهيم القرآن — أبو الأعلى المودودي
translation/303|حسان ناهي
translation/304|محمد صالح
translation/305|محمد إبراهيم جوناكري
translation/311|القرآن المقدّس (الترجمة المالطية)
translation/423|الترجمة البنجابية — عارف حليم
translation/424|محمد بابا غطوبو
translation/425|الترجمة الخميرية — مركز رواد الترجمة
translation/426|د. مصطفى خطاب، «القرآن الجلي»
translation/427|الترجمة الكردية — صلاح الدين
translation/428|الترجمة الصينية — محمد سليمان
translation/429|محمد حمزة بتور
translation/430|الترجمة الكورية — مركز رواد الترجمة
translation/431|ترجمة اللينغالا
translation/432|الترجمة الملغاشية — مركز رواد الترجمة
translation/433|الترجمة الجورجية
translation/434|الترجمة الكردية الكرمانجية
translation/435|الترجمة الفلانية
translation/436|الترجمة الكرواتية — مركز رواد الترجمة
translation/437|المركز الإسلامي الهولندي
translation/438|الترجمة الأمهرية — محمد زين زهر الدين
translation/439|الترجمة الصينية — بصائر
translation/44|الترجمة الهندية كلمة كلمة
translation/440|الترجمة البشتوية — سرفراز
translation/441|الترجمة الفلبينية (الإيرانونية)
translation/442|الترجمة الكنادية — بشير ميسوري
translation/443|الترجمة الفلبينية (البيسايا) — مركز رواد الترجمة
translation/444|ترجمة لغة اللوهيا
translation/445|الترجمة الفلبينية (المجندناو) — مركز رواد الترجمة
translation/446|الترجمة الروسية — أبو عادل
translation/447|الترجمة الأوزبكية — مركز رواد الترجمة
translation/448|الترجمة القيرغيزية — شمس الدين حكيموف
translation/449|الترجمة البشتوية — مركز رواد الترجمة
translation/450|ترجمة الشيشيوا
translation/451|د. وليد بليهش العمري
translation/452|الشيخ محمود عبد القادر حمزة
translation/464|الترجمة اليونانية
translation/465|الترجمة الرومانية
translation/466|الترجمة السواحلية — مركز رواد الترجمة
translation/467|الترجمة الألمانية — مركز رواد الترجمة
translation/472|الترجمة الألمانية كلمة كلمة
translation/564|الترجمة الإنجليزية الملونة كلمة كلمة
translation/91|الترجمة الفارسية كلمة كلمة
translation/93|الترجمة الأردية كلمة كلمة
translation/94|الترجمة البنغالية كلمة كلمة
translation/95|الترجمة الفرنسية كلمة كلمة
translation/96|الترجمة الإندونيسية كلمة كلمة
translation/97|الترجمة الروسية كلمة كلمة
translation/98|الترجمة التاميلية كلمة كلمة
translation/99|الترجمة التركية كلمة كلمة
translation/azeez-ur-rahman-telugu-translation|محمد عزيز الرحمن
translation/bn-translation-rowwad-center|الترجمة البنغالية — مركز رواد الترجمة
translation/om-rowwad|الترجمة الأورومية — مركز رواد الترجمة
translation/sn-dar-ilam-institute|ترجمة الشونا — معهد دار العلم
translation/tk-kurany|القرآن الكريم باللغة التركمانية
translation/zu-abdel-jaffer|ترجمة الزولو — عادل جعفر
tafsir/22|تفسير ابن كثير
tafsir/23|تفسير القرطبي (الجامع لأحكام القرآن)
tafsir/24|تفسير السعدي — بالعربية
tafsir/25|التحرير والتنوير لابن عاشور
tafsir/250|السراج في بيان غريب القرآن
tafsir/251|المختصر في تفسير القرآن الكريم — بالعربية
tafsir/252|المختصر في تفسير القرآن الكريم — بالبوسنية
tafsir/253|المختصر في تفسير القرآن الكريم — بالإيطالية
tafsir/254|المختصر في تفسير القرآن الكريم — بالفلبينية (تجالوج)
tafsir/255|المختصر في تفسير القرآن الكريم — بالآسامية
tafsir/256|المختصر في تفسير القرآن الكريم — بالمليبارية
tafsir/257|المختصر في تفسير القرآن الكريم — بالخميرية
tafsir/258|المختصر في تفسير القرآن الكريم — بالتركية
tafsir/259|المختصر في تفسير القرآن الكريم — بالفرنسية
tafsir/26|التفسير الوسيط لطنطاوي
tafsir/260|المختصر في تفسير القرآن الكريم — بالإندونيسية
tafsir/261|المختصر في تفسير القرآن الكريم — بالفيتنامية
tafsir/262|المختصر في تفسير القرآن الكريم — بالروسية
tafsir/263|المختصر في تفسير القرآن الكريم — بالفارسية
tafsir/264|المختصر في تفسير القرآن الكريم — بالصينية
tafsir/265|المختصر في تفسير القرآن الكريم — باليابانية
tafsir/266|المختصر في تفسير القرآن الكريم — بالإنجليزية
tafsir/267|المختصر في تفسير القرآن الكريم — بالبنغالية
tafsir/268|المختصر في تفسير القرآن الكريم — بالإسبانية
tafsir/27|تفسير البغوي (معالم التنزيل)
tafsir/28|في ظلال القرآن
tafsir/283|تفسير السعدي
tafsir/29|تفسير بيان القرآن
tafsir/30|تفسير ابن كثير
tafsir/306|تفسير ابن كثير
tafsir/307|تفسير ابن كثير
tafsir/308|تفسير السعدي
tafsir/309|تفسير السعدي — بالأردية
tafsir/31|تفسير ابن كثير
tafsir/310|تفسير السعدي
tafsir/32|تفسير أحسن البيان
tafsir/33|تفسير أبي بكر زكريا
tafsir/34|معارف القرآن
tafsir/35|تفسير ابن كثير
tafsir/36|تفسير السعدي — بالروسية
tafsir/37|تفسير الطبري (جامع البيان)
tafsir/38|التفسير الميسر
tafsir/39|تفسير فتح المجيد
tafsir/40|تفسير ريبر — بالكردية
tafsir/42|تذكير القرآن (وحيد الدين خان)
tafsir/43|تذكير القرآن (وحيد الدين خان)
tafsir/453|المختصر في تفسير القرآن الكريم — بالسنهالية
tafsir/484|تفسير السعدي — بالتركية
tafsir/485|تفسير السعدي — بالفارسية
tafsir/486|تفسير ابن عثيمين
tafsir/487|تحليل كلمات القرآن
tafsir/488|تفسير الرازي (مفاتيح الغيب)
tafsir/489|الوجيز للواحدي
tafsir/490|تفسير مكي بن أبي طالب (الهداية إلى بلوغ النهاية)
tafsir/491|تفسير ابن جزي (التسهيل لعلوم التنزيل)
tafsir/492|موسوعة التفسير المأثور
tafsir/493|الدر المنثور للسيوطي
tafsir/494|فتح القدير للشوكاني
tafsir/495|فتح البيان للقنوجي
tafsir/496|تفسير ابن الجوزي (زاد المسير)
tafsir/497|تفسير أبي السعود (إرشاد العقل السليم)
tafsir/498|نظم الدرر للبقاعي
tafsir/499|تفسير ابن أبي زمنين
tafsir/500|تفسير ابن القيم
tafsir/501|تفسير الألوسي (روح المعاني)
tafsir/502|تفسير ابن أبي حاتم
tafsir/503|تفسير السعدي — بالإندونيسية
tafsir/504|الإعراب الميسر
tafsir/505|الدر المصون للسمين الحلبي
tafsir/506|إعراب القرآن للدرويش
tafsir/507|أيسر التفاسير لأبي بكر جابر الجزائري
tafsir/508|جامع البيان للإيجي
tafsir/509|المحرر الوجيز لابن عطية
tafsir/510|الكشاف للزمخشري
tafsir/511|التفسير البسيط للواحدي
tafsir/512|تفسير الماوردي (النكت والعيون)
tafsir/513|تفسير السمرقندي (بحر العلوم)
tafsir/514|تفسير النسفي (مدارك التنزيل)
tafsir/515|إعراب القرآن للدعاس
tafsir/516|اللباب في علوم الكتاب لابن عادل
tafsir/517|تدبر وعمل
tafsir/518|تفسير البيضاوي (أنوار التنزيل)
tafsir/519|الميسر في غريب القرآن الكريم
tafsir/520|الجدول في إعراب القرآن
tafsir/521|القراءات — الموسوعة القرآنية
tafsir/522|النشر في القراءات العشر لابن الجزري
tafsir/523|تفسير الجلالين
tafsir/524|محاسن التأويل للقاسمي
tafsir/525|أضواء البيان للشنقيطي
tafsir/526|البحر المحيط لأبي حيان
tafsir/527|تفسير الثعالبي (الجواهر الحسان)
tafsir/528|تفسير الثعلبي (الكشف والبيان)
tafsir/529|تفسير السمعاني
tafsir/533|المختصر في تفسير القرآن الكريم — بالبشتوية
tafsir/534|المختصر في تفسير القرآن الكريم — بالفلانية
tafsir/535|المختصر في تفسير القرآن الكريم — بالهندية
tafsir/536|المختصر في تفسير القرآن الكريم — بالقيرغيزية
tafsir/537|المختصر في تفسير القرآن الكريم — بالأذرية
tafsir/538|المختصر في تفسير القرآن الكريم — بالأوزبكية
tafsir/539|المختصر في تفسير القرآن الكريم — بالأويغورية
tafsir/540|المختصر في تفسير القرآن الكريم — بالتلغوية
tafsir/541|المختصر في تفسير القرآن الكريم — بالتايلندية
tafsir/542|المختصر في تفسير القرآن الكريم — بالكردية
tafsir/543|المختصر في تفسير القرآن الكريم — بالصربية
tafsir/554|المختصر في تفسير القرآن الكريم — بالتاميلية
tafsir/563|مخططات العلاقات النحوية للآيات
tafsir/english-tafsir-al-jalalayn|تفسير الجلالين — بالإنجليزية
tafsir/id-tafsir-jalalayn|تفسير الجلالين
transliteration/71|النقل الصوتي الإنجليزي كلمة كلمة
transliteration/468|النقل الصوتي التركي
transliteration/469|النقل الصوتي الإنجليزي (بالتجويد)
transliteration/475|النقل الصوتي بالمقاطع (2)
transliteration/476|النقل الصوتي بالمقاطع (القديم)
transliteration/477|النقل الصوتي بالمقاطع
transliteration/478|النقل الصوتي الإنجليزي (نسق RTF المحدَّث)
transliteration/72|النقل الصوتي
transliteration/en-transliteration-rtf-markup|النقل الصوتي الإنجليزي (نسق RTF)
transliteration/te-transliteration|النقل الصوتي التلغوي
quran-metadata/70|أسماء السور
quran-metadata/63|أرباع الأحزاب
quran-metadata/64|مواضع السجود
quran-metadata/65|الركوعات
quran-metadata/66|المنازل
quran-metadata/67|الأحزاب
quran-metadata/68|الأجزاء
quran-metadata/69|الآيات
mushaf-layout/569|مصحف مبني على الوصلات (SVG)
mushaf-layout/19|تخطيط مصحف المجمع الإصدار الرابع (طبعة 1441هـ)
mushaf-layout/10|تخطيط مصحف المجمع الإصدار الثاني (طبعة 1421هـ)
mushaf-layout/11|تخطيط المصحف الهندي الباكستاني، 16 سطرًا (شركة تاج)
mushaf-layout/12|تخطيط المصحف الهندي الباكستاني، 15 سطرًا (قدرة الله)
mushaf-layout/15|تخطيط مصحف المجمع الإصدار الأول (طبعة 1405هـ)
mushaf-layout/21|تخطيط «ديجيتال خط» (مصحف المجمع الإصدار الثاني، طبعة 1421هـ)
mushaf-layout/236|تخطيط المصحف الهندي الباكستاني، 13 سطرًا (قدرة الله)
mushaf-layout/313|تخطيط المصحف الهندي الباكستاني، 13 سطرًا (شركة تاج)
mushaf-layout/570|مصحف قطر
mushaf-layout/571|المصحف الهندي الباكستاني، 9 أسطر (غابا)
mushaf-layout/8|تخطيط مصحف نستعليق للمجمع، 15 سطرًا
recitation/102|عبد الرحمن السديس
recitation/103|ياسر الدوسري
recitation/104|هاني الرفاعي
recitation/106|محمد الطبلاوي
recitation/107|سعود الشريم
recitation/108|محمد صديق المنشاوي
recitation/109|خليفة الطنيجي
recitation/110|محمود خليل الحصري
recitation/111|محمود خليل الحصري
recitation/112|محمود خليل الحصري
recitation/113|ماهر المعيقلي
recitation/114|عبد الباسط عبد الصمد
recitation/115|عبد الباسط عبد الصمد
recitation/116|عبد الرحمن السديس
recitation/117|أبو بكر الشاطري
recitation/118|مشاري راشد العفاسي
recitation/119|سعد الغامدي
recitation/314|محمد صديق المنشاوي (مع الأطفال)
recitation/315|أبو بكر الشاطري
recitation/316|محمود خليل الحصري
recitation/317|سعود الشريم
recitation/318|محمد أيوب مع ميكائيل ووترز [ترجمة محسن خان]
recitation/319|شاكر قاسمي مع أسلم أطهر [ترجمة بكثال]
recitation/320|صلاح البدير
recitation/321|عزيز عليلي
recitation/322|تراويح المسجد النبوي 1423
recitation/323|عبد الباسط عبد الصمد مع نعيم سلطان [ترجمة بكثال]
recitation/324|السديس والشريم مع نعيم سلطان [ترجمة بكثال]
recitation/325|الحسيني العزازي (مع الأطفال)
recitation/326|عبد الباسط عبد الصمد مع إبراهيم ووك [ترجمة صحيح إنترناشونال]
recitation/327|مشاري راشد العفاسي مع إبراهيم ووك [ترجمة صحيح إنترناشونال]
recitation/328|عبد الرشيد صوفي [رواية السوسي]
recitation/329|صداقت علي
recitation/330|حمد سنان
recitation/331|عبد الله بصفر مع إبراهيم ووك [ترجمة صحيح إنترناشونال]
recitation/332|محمود خليل الحصري (مع الأطفال)
recitation/333|هاني الرفاعي
recitation/334|محمود خليل الحصري — المصحف المعلم
recitation/335|سعد الغامدي
recitation/336|فارس عباد
recitation/337|عبد الرزاق بن عبطان الدليمي [مجود]
recitation/338|عبد الله علي جابر
recitation/339|محمد عبد الكريم
recitation/340|عبد الله خياط
recitation/341|أحمد نعينع
recitation/342|محمد حسان
recitation/343|عادل الكلباني
recitation/344|حاتم فريد — تراويح 1432
recitation/345|حاتم فريد — تراويح 1431
recitation/346|مصطفى إسماعيل
recitation/347|محمد سليمان باتيل
recitation/348|محمد الطبلاوي
recitation/349|محمد إسماعيل المقدم
recitation/350|عماد زهير حافظ
recitation/351|ياسر الدوسري
recitation/352|تراويح المسجد النبوي 1429
recitation/353|تراويح المسجد النبوي 1430
recitation/354|تراويح المسجد النبوي 1432
recitation/355|إبراهيم الأخضر
recitation/356|ناصر القطامي
recitation/357|عبد الكريم الحازمي
recitation/358|محمد أيوب [تراويح]
recitation/359|عبد المنعم عبد المبدئ
recitation/360|عبد الرشيد صوفي [رواية أبي الحارث عن الكسائي]
recitation/361|سهل ياسين
recitation/362|صلاح بو خاطر
recitation/363|عبد الرشيد صوفي [رواية الدوري عن أبي عمرو]
recitation/364|عبد الرشيد صوفي [رواية شعبة عن عاصم]
recitation/365|علي الحذيفي [رواية قالون]
recitation/366|أبو بكر الشاطري [تراويح]
recitation/367|تراويح المسجد الحرام 1434
recitation/368|محمود خليل الحصري
recitation/369|تراويح المسجد النبوي 1435
recitation/370|أكرم العلاقمي
recitation/371|علي حجاج السويسي
recitation/372|محمود علي البنا
recitation/373|وديع حمادي اليمني
recitation/374|تراويح المسجد الحرام 1437
recitation/375|فاتح سفراغيتش
recitation/376|عاصم عبد العليم
recitation/377|عبد الله عبدل
recitation/378|عبد الرشيد صوفي [رواية السوسي، 2020]
recitation/379|عادل الكلباني
recitation/380|حاتم فريد — تراويح 1430
recitation/381|محمود خليل الحصري (المصحف المعلم)
recitation/382|تراويح المسجد النبوي 1434
recitation/383|محمد أيوب
recitation/384|توفيق الصايغ
recitation/385|عبد الله علي جابر [تراويح]
recitation/386|تراويح المسجد النبوي 1436
recitation/387|تراويح المسجد النبوي 1437
recitation/388|بندر بليلة
recitation/389|خليفة الطنيجي
recitation/390|تراويح المسجد النبوي 1439
recitation/391|تراويح المسجد النبوي 1440
recitation/392|تراويح المسجد النبوي 1441
recitation/393|تراويح المسجد النبوي 1442
recitation/394|تراويح المسجد الحرام 1438
recitation/395|محمد صديق المنشاوي
recitation/396|محمد صديق المنشاوي
recitation/397|تراويح المسجد الحرام 1439
recitation/398|تراويح المسجد الحرام 1440
recitation/399|تراويح المسجد الحرام 1441
recitation/400|تراويح المسجد الحرام 1442
recitation/401|نورين محمد صديق [رواية الدوري عن أبي عمرو]
recitation/402|سعود الشريم [تلاوة قديمة]
recitation/403|السديس والشريم [تلاوة قديمة]
recitation/404|عبد الله علي جابر
recitation/405|ماهر المعيقلي
recitation/407|عبد الرحمن السديس
recitation/408|عبد الباسط عبد الصمد
recitation/409|عبد الله المطرود
recitation/410|عبد الودود حنيف
recitation/412|السديس والشريم مع أسلم أطهر [ترجمة بكثال]
recitation/413|عبد الودود حنيف
recitation/414|مشاري راشد العفاسي (بث مباشر)
recitation/415|عبد الله عواد الجهني
recitation/416|عبد الله بصفر
recitation/417|نبيل الرفاعي
recitation/418|علي بن عبد الرحمن الحذيفي
recitation/419|محمد جبريل
recitation/420|خالد الجليل
recitation/421|هادي توري
recitation/422|ياسر الدوسري
recitation/471|أحمد النفيس — آية آية
recitation/530|خالد القحطاني
recitation/562|ماهر المعيقلي
recitation/567|محمود خليل الحصري — مجود
recitation/572|منصور السالمي
recitation/abdul-basit-mujawwad-recitation|عبد الباسط عبد الصمد — مجود
recitation/ahmad-alnufais-gapless|أحمد النفيس
recitation/mishari-al-afasy-murattal-recitation|مشاري راشد العفاسي — مرتل
surah-info/3|معلومات السور — بالإنجليزية
surah-info/4|معلومات السور — بالأردية
surah-info/454|معلومات السور — بالإندونيسية
surah-info/5|معلومات السور — بالتاميلية
surah-info/6|معلومات السور — بالإيطالية
surah-info/7|معلومات السور — بالمليبارية
ayah-theme/62|موضوعات الآيات
ayah-topics/45|الموضوعات
similar-ayah/74|الآيات المتماثلة
mutashabihat/73|متشابهات القرآن
font/240|خط التجويد الإصدار الرابع (مجمع الملك فهد)
font/qpc-warsh-font|خط ورش (مجمع الملك فهد)
font/237|خط أسماء السور الملون الإصدار الرابع
font/238|خط المجمع الإصدار الأول
font/242|خط نستعليق الهندي الباكستاني
font/243|خط القرآن «مي» (Me Quran)
font/245|خط حفص (مجمع الملك فهد)
font/247|خط «ديجيتال خط» الإصدار الثاني
font/248|خط «ديجيتال خط» الإصدار الأول
font/249|خط المجمع الإصدار الثاني
font/455|خط أسماء السور الإصدار الثاني
font/456|خط أسماء السور الإصدار الأول
font/457|خطوط أسماء السور الإصدار الرابع
font/458|خط ترويسة السورة
font/459|خط أسماء الأجزاء
font/462|خط نستعليق (مجمع الملك فهد)
font/568|خط «ديجيتال خط» الهندي الباكستاني
font/575|خط لغة الإشارة العربية
font/header-juz-name-svg|صور أسماء الأجزاء للترويسة (SVG)
font/juz-name-header-font|خط ترويسة أسماء الأجزاء
font/qpc-douri-font|خط الدوري (مجمع الملك فهد)
font/qpc-qaloun-font|خط قالون (مجمع الملك فهد)
font/qpc-shuba-font|خط شعبة (مجمع الملك فهد)
font/qpc-sousi-font|خط السوسي (مجمع الملك فهد)
font/surah-name-header-font|خط ترويسة أسماء السور
font/surah-name-header-svg|صور ترويسة أسماء السور
morphology/quran-word-roots|جذور الكلمات
morphology/75|المداخل المعجمية للكلمات
morphology/77|جذوع الكلمات
morphology/481|جذوع كلمات الآيات
morphology/482|جذور كلمات الآيات
morphology/483|المداخل المعجمية لكلمات الآيات
`;

const ARABIC = new Map(NAMES.trim().split('\n').map(line => { const at = line.indexOf('|'); return [line.slice(0, at), line.slice(at + 1)] as const; }));

/** A resource's name in the interface's language. `resourceId` is the catalogue's id (`tafsir/22`). */
export function quranResourceName(resource: { id?: string; resourceId?: string; title?: string | null } | null | undefined, lang: string): string {
  if (!resource) return '';
  const title = resource.title ?? '';
  if (lang !== 'ar') return title;
  return ARABIC.get(resource.resourceId ?? '') ?? ARABIC.get(resource.id ?? '') ?? title;
}

const TAGS: Record<string, string> = { hafs: 'حفص', warsh: 'ورش', qaloun: 'قالون', qalun: 'قالون', shuba: 'شعبة', sousi: 'السوسي', douri: 'الدوري', murattal: 'مرتل', mujawwad: 'مجود', muallim: 'معلم', arabic: 'العربية', english: 'الإنجليزية' };
export const quranTagName = (tag: string, lang: string): string => (lang === 'ar' ? TAGS[tag.trim().toLowerCase()] : undefined) ?? tag;

export const quranResourceNameIds = (): string[] => [...ARABIC.keys()];

/** quran.ai's editions that are not named in Arabic: `id|name|author`. */
const ONLINE = `
en-ibn-kathir|تفسير ابن كثير (مختصر بالإنجليزية)|إسماعيل بن كثير
en-maarif-ul-quran|معارف القرآن|المفتي محمد شفيع العثماني
en-tazkirul-quran|تذكير القرآن|وحيد الدين خان
de-bubenheim|معاني القرآن (بالألمانية)|فرنك بوبنهايم ونديم إلياس
en-abdel-haleem|القرآن (بالإنجليزية)|محمد عبد الحليم
en-al-hilali-khan|تفسير معاني القرآن الكريم (بالإنجليزية)|محمد تقي الدين الهلالي ومحمد محسن خان
en-al-maududi|تفهيم القرآن (بالإنجليزية)|أبو الأعلى المودودي
en-pickthall|معنى القرآن المجيد (بالإنجليزية)|محمد مارمادوك بكثال
en-sahih-international|القرآن: ترجمة المعاني بالإنجليزية|صحيح إنترناشونال
en-taqi-usmani|القرآن الكريم (بالإنجليزية)|المفتي محمد تقي العثماني
en-yusufali|القرآن الكريم: النص والترجمة والتعليق (بالإنجليزية)|عبد الله يوسف علي
es-isa-garcia|القرآن: ترجمة مشروحة (بالإسبانية)|محمد عيسى غارسيا
es-montada-islamic-foundation|القرآن الكريم (ترجمة بالإسبانية)|مؤسسة المنتدى الإسلامي
es-noor-international-center|القرآن الكريم: ترجمة المعاني (بالإسبانية)|مركز نور إنترناشونال
fr-hamidullah|القرآن الكريم: ترجمة معاني آياته (بالفرنسية)|محمد حميد الله
fr-montada-islamic-foundation|القرآن الكريم (ترجمة بالفرنسية)|مؤسسة المنتدى الإسلامي
fr-rashid-maash|القرآن: ترجمة معاني آياته (بالفرنسية)|رشيد معاش
he-dar-al-salam-center|ترجمة معاني القرآن الكريم (بالعبرية)|مركز دار السلام
id-id|القرآن وترجمته (وزارة الشؤون الدينية)|وزارة الشؤون الدينية الإندونيسية
id-king-fahd-quran-complex|القرآن الكريم وترجمته (المدينة)|مجمع الملك فهد لطباعة المصحف الشريف
id-the-sabiq-company|القرآن وترجمته (بالإندونيسية)|شركة سابق
it-hamza-roberto-piccardo|القرآن الكريم: ترجمة معانيه (بالإيطالية)|حمزة روبرتو بيكاردو
ja-ryoichi-mita|القرآن الكريم (باليابانية)|ريوتشي ميتا (عمر ميتا)
ja-saeed-sato|القرآن الكريم: شرح وترجمة (باليابانية)|سعيد ساتو
ru-abu-adel|القرآن: ترجمة المعاني مع تفسير موجز (بالروسية)|أبو عادل
ru-kuliev|القرآن الكريم: ترجمة المعاني (بالروسية)|إلمير كولييف
ru-ministry-of-awqaf|المنتخب: ترجمة معاني القرآن الكريم (بالروسية)|وزارة الأوقاف المصرية
sv-knut|رسالة القرآن (بالسويدية)|محمد كنوت برنستروم
tr-diyanet|معاني القرآن الكريم (بالتركية)|رئاسة الشؤون الدينية التركية
tr-hamdi|الدين الحق لغة القرآن (بالتركية)|ألماليلي حمدي يازر
ur-bayan-ul-quran|بيان القرآن (بالأردية)|د. إسرار أحمد
ur-fatah-muhammad-jalandhari|القرآن الكريم: ترجمة أردية|فتح محمد جالندهري
ur-junagarri|القرآن الكريم: ترجمة أردية|محمد إبراهيم جوناكري
ur-maulana-wahid-uddin-khan-urdu|تذكير القرآن (بالأردية)|وحيد الدين خان
`;

const ONLINE_ARABIC = new Map(ONLINE.trim().split('\n').map(line => { const [id, name, author] = line.split('|'); return [id, { name, author }] as const; }));

/** A quran.ai edition's name and author in the interface's language. */
export function quranEditionName(edition: { id: string; name: string; author: string }, lang: string): { name: string; author: string } {
  return (lang === 'ar' && ONLINE_ARABIC.get(edition.id)) || { name: edition.name, author: edition.author };
}
