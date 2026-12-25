-- 膳待基础食物扩充：USDA FoodData Central SR Legacy
-- 执行前请先执行 000_base.sql 和 foods_catalog_v2.sql。
-- 所有营养值均为 USDA 可食部分每 100 g；不把基础食物数值冒充中式混合菜配方。
begin;

insert into public.foods (
  name, dish_category, cooking_methods, diet_type, gi_index, base_weight,
  carbs, sodium, protein, calories, fat, fiber, potassium,
  basic_tastes, flavor_profiles, aliases, ingredients, suitable_meals,
  source_name, source_url, source_record_id, source_confidence, nutrition_basis,
  gi_value, gi_source_name, gi_source_url
) values
('米饭','主食','["煮"]','纯素',null,100,28.17,1,2.69,130,0.28,0.4,35,'["淡"]','["本味"]','["白米饭","大米饭"]','["大米"]','["早上","中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=168878','168878','high','per_100g_edible',null,null,null),
('糙米饭（长粒米，熟）','主食','["煮"]','纯素',null,100,25.58,4,2.74,123,0.97,1.6,86,'["淡"]','["本味"]','["糙米饭"]','["糙米"]','["早上","中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=169704','169704','high','per_100g_edible',null,null,null),
('燕麦粥（加盐，熟）','主食','["煮"]','纯素',null,100,12,71,2.54,71,1.52,1.7,70,'["淡"]','["本味"]','["燕麦粥","燕麦片粥"]','["燕麦","水","盐"]','["早上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=171675','171675','high','per_100g_edible',null,null,null),
('小米（熟）','主食','["煮"]','纯素',null,100,23.67,1,3.51,119,1,1.3,62,'["淡"]','["本味"]','["熟小米"]','["小米"]','["早上","中午"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=168871','168871','high','per_100g_edible',null,null,null),
('藜麦（熟）','主食','["煮"]','纯素',null,100,21.3,7,4.4,120,1.92,2.8,172,'["淡"]','["本味"]','["熟藜麦"]','["藜麦"]','["早上","中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=168917','168917','high','per_100g_edible',null,null,null),
('水煮土豆（去皮，无盐）','主食','["煮"]','纯素',null,100,20.01,5,1.71,86,0.1,1.8,328,'["淡"]','["本味"]','["水煮马铃薯"]','["土豆"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=170440','170440','high','per_100g_edible',null,null,null),
('红薯（烤，带皮）','主食','["烤"]','纯素',null,100,20.71,36,2.01,90,0.15,3.3,475,'["甜"]','["本味"]','["烤地瓜","烤甘薯"]','["红薯"]','["早上","中午"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=168483','168483','high','per_100g_edible',null,null,null),
('鸡胸肉（烤，去皮）','热菜','["烤"]','纯荤',null,100,0,74,31.02,165,3.57,0,256,'["鲜"]','["本味"]','["烤鸡胸","鸡胸肉"]','["鸡胸肉"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=171477','171477','high','per_100g_edible',null,null,null),
('三文鱼（大西洋野生，熟）','热菜','["烤"]','纯荤',null,100,0,56,25.44,182,8.13,0,628,'["鲜"]','["本味"]','["烤三文鱼","鲑鱼"]','["三文鱼"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=171998','171998','high','per_100g_edible',null,null,null),
('虾仁（熟）','热菜','["煮"]','纯荤',null,100,0.2,111,23.98,99,0.28,null,259,'["鲜"]','["本味"]','["熟虾","虾仁"]','["虾"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=175180','175180','high','per_100g_edible',null,null,null),
('瘦猪里脊（烤）','热菜','["烤"]','纯荤',null,100,0,57,26.17,143,3.51,0,421,'["鲜"]','["本味"]','["烤猪里脊","猪里脊"]','["猪里脊"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=168250','168250','high','per_100g_edible',null,null,null),
('牛西冷（烤，瘦肉）','热菜','["烤"]','纯荤',null,100,0,64,30.55,183,5.79,0,393,'["鲜"]','["本味"]','["烤牛肉","牛西冷"]','["牛肉"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=168634','168634','high','per_100g_edible',null,null,null),
('水煮蛋','热菜','["煮"]','半荤半素',null,100,1.12,124,12.58,155,10.61,0,126,'["鲜"]','["本味"]','["鸡蛋","白煮蛋"]','["鸡蛋"]','["早上","中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=173424','173424','high','per_100g_edible',null,null,null),
('豆腐（普通，生）','热菜','["拌"]','纯素',null,100,1.87,7,8.08,76,4.78,0.3,121,'["淡"]','["本味"]','["嫩豆腐","白豆腐"]','["大豆","豆腐"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=172476','172476','high','per_100g_edible',null,null,null),
('西兰花（煮，无盐）','热菜','["煮"]','纯素',null,100,7.18,41,2.38,35,0.41,3.3,293,'["淡"]','["本味"]','["青花菜"]','["西兰花"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=169967','169967','high','per_100g_edible',null,null,null),
('菠菜（煮，无盐）','热菜','["煮"]','纯素',null,100,3.75,70,2.97,23,0.26,2.4,466,'["淡"]','["本味"]','["熟菠菜"]','["菠菜"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=168463','168463','high','per_100g_edible',null,null,null),
('胡萝卜（煮，无盐）','热菜','["煮"]','纯素',null,100,8.22,42,0.76,35,0.18,3,235,'["甜"]','["本味"]','["熟胡萝卜"]','["胡萝卜"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=170394','170394','high','per_100g_edible',null,null,null),
('卷心菜（煮，无盐）','热菜','["煮"]','纯素',null,100,5.51,8,1.27,23,0.06,1.9,196,'["淡"]','["本味"]','["包菜","圆白菜"]','["卷心菜"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=169976','169976','high','per_100g_edible',null,null,null),
('黄瓜（带皮，生）','凉菜','["拌"]','纯素',null,100,3.63,2,0.65,15,0.11,0.5,147,'["淡"]','["本味"]','["生黄瓜"]','["黄瓜"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=168409','168409','high','per_100g_edible',null,null,null),
('西红柿（生）','凉菜','["拌"]','纯素',null,100,3.89,5,0.88,18,0.2,1.2,237,'["酸"]','["本味"]','["西红柿","生番茄"]','["番茄"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=170457','170457','high','per_100g_edible',null,null,null),
('茄子（煮，无盐）','热菜','["煮"]','纯素',null,100,8.73,2,0.83,35,0.23,2.5,123,'["淡"]','["本味"]','["熟茄子"]','["茄子"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=169229','169229','high','per_100g_edible',null,null,null),
('白蘑菇（煮，无盐）','热菜','["煮"]','纯素',null,100,5.29,2,2.17,28,0.47,2.2,356,'["鲜"]','["本味"]','["口蘑","白蘑菇"]','["蘑菇"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=169252','169252','high','per_100g_edible',null,null,null),
('鹰嘴豆（煮，无盐）','主食','["煮"]','纯素',null,100,27.42,7,8.86,164,2.59,7.6,291,'["淡"]','["本味"]','["鹰嘴豆","鸡豆"]','["鹰嘴豆"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=173757','173757','high','per_100g_edible',null,null,null),
('小扁豆（煮，无盐）','主食','["煮"]','纯素',null,100,20.13,2,9.02,116,0.38,7.9,369,'["淡"]','["本味"]','["扁豆","熟小扁豆"]','["小扁豆"]','["中午","晚上"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=172421','172421','high','per_100g_edible',null,null,null),
('苹果（带皮，生）','小食','["生食"]','纯素',null,100,13.81,1,0.26,52,0.17,2.4,107,'["酸","甜"]','["本味"]','["生苹果"]','["苹果"]','["早上","下午"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=171688','171688','high','per_100g_edible',null,null,null),
('香蕉（生）','小食','["生食"]','纯素',null,100,22.84,1,1.09,89,0.33,2.6,358,'["甜"]','["本味"]','["生香蕉"]','["香蕉"]','["早上","下午"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=173944','173944','high','per_100g_edible',47,'University of Sydney GI Search','https://glycemicindex.com/gi-search/?food_name=banana'),
('橙子（生）','小食','["生食"]','纯素',null,100,11.75,0,0.94,47,0.12,2.4,181,'["酸","甜"]','["本味"]','["生橙"]','["橙子"]','["早上","下午"]','USDA FoodData Central SR Legacy','https://fdc.nal.usda.gov/food-search?query=169097','169097','high','per_100g_edible',null,null,null)
on conflict (name) do update set
  aliases = excluded.aliases, ingredients = excluded.ingredients, suitable_meals = excluded.suitable_meals,
  dish_category = excluded.dish_category, cooking_methods = excluded.cooking_methods, diet_type = excluded.diet_type,
  gi_index = excluded.gi_index, base_weight = excluded.base_weight, carbs = excluded.carbs, sodium = excluded.sodium,
  protein = excluded.protein, calories = excluded.calories, fat = excluded.fat, fiber = excluded.fiber, potassium = excluded.potassium,
  basic_tastes = excluded.basic_tastes, flavor_profiles = excluded.flavor_profiles,
  source_name = excluded.source_name, source_url = excluded.source_url, source_record_id = excluded.source_record_id,
  source_confidence = excluded.source_confidence, nutrition_basis = excluded.nutrition_basis,
  gi_value = excluded.gi_value, gi_source_name = excluded.gi_source_name, gi_source_url = excluded.gi_source_url,
  verified_at = current_date;

commit;

-- USDA FoodData Central: https://fdc.nal.usda.gov/ （CC0）
-- GI 数据库：University of Sydney Glycemic Index Search，具体品种/做法可能不同。
