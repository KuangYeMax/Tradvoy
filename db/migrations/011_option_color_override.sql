-- 原版默认颜色不回填、不改。自定义颜色是可清除的独立展示设置。
ALTER TABLE app.options ADD COLUMN color_override text CHECK (color_override IN ('gray', 'blue', 'green', 'orange', 'red', 'purple'));
GRANT UPDATE (color_override) ON app.options TO tradvoy_app;
