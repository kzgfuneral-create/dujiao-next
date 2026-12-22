package migrations

import (
	"fmt"
	"testing"
	"time"

	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	settingsstore "github.com/dujiao-next/internal/modules/settings/infrastructure/gormstore"
	"github.com/dujiao-next/internal/platform/database/gormdb"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

// setupFacetSeedTestDB 准备一个内存库，并把全局 DB 指向它。
func setupFacetSeedTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	previousDB := gormdb.DB
	t.Cleanup(func() {
		gormdb.DB = previousDB
	})
	dsn := fmt.Sprintf("file:facet_seed_test_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	gormdb.DB = db
	if err := db.AutoMigrate(
		&facetdomain.Facet{},
		&facetdomain.FacetValue{},
		&facetdomain.ProductFacetValue{},
		&settingsstore.SettingRecord{},
	); err != nil {
		t.Fatalf("auto migrate facet seed schema failed: %v", err)
	}
	return db
}

// TestEnsureFacetSeedMigrationIsIdempotent 校验重复启动不产生重复维度/取值（契约 §5 第 6 条）。
func TestEnsureFacetSeedMigrationIsIdempotent(t *testing.T) {
	db := setupFacetSeedTestDB(t)

	if err := ensureFacetSeedMigration(); err != nil {
		t.Fatalf("first seed run failed: %v", err)
	}
	firstSummary, err := facetSeedSummary(db)
	if err != nil {
		t.Fatalf("first seed summary failed: %v", err)
	}
	firstFacets := countSeedFacets(t, db)
	firstValues := countSeedFacetValues(t, db)

	// 第二次运行：标记已置位，直接跳过。
	if err := ensureFacetSeedMigration(); err != nil {
		t.Fatalf("second seed run failed: %v", err)
	}
	secondSummary, err := facetSeedSummary(db)
	if err != nil {
		t.Fatalf("second seed summary failed: %v", err)
	}
	if firstSummary != secondSummary {
		t.Fatalf("facet seed is not idempotent:\nfirst  %s\nsecond %s", firstSummary, secondSummary)
	}
	if countSeedFacets(t, db) != firstFacets {
		t.Fatalf("facet count changed after second run: want %d got %d", firstFacets, countSeedFacets(t, db))
	}
	if countSeedFacetValues(t, db) != firstValues {
		t.Fatalf("facet value count changed after second run: want %d got %d", firstValues, countSeedFacetValues(t, db))
	}

	// 契约 §2.5：type 6 个取值 + region 8 个取值。
	var typeFacet facetdomain.Facet
	if err := db.Where("slug = ?", "type").First(&typeFacet).Error; err != nil {
		t.Fatalf("find type facet: %v", err)
	}
	var regionFacet facetdomain.Facet
	if err := db.Where("slug = ?", "region").First(&regionFacet).Error; err != nil {
		t.Fatalf("find region facet: %v", err)
	}
	if !typeFacet.IsActive || !regionFacet.IsActive {
		t.Fatalf("seeded facets must be active")
	}
	typeValues := countSeedValuesOfFacet(t, db, typeFacet.ID)
	regionValues := countSeedValuesOfFacet(t, db, regionFacet.ID)
	if typeValues != 6 {
		t.Fatalf("expected 6 type values, got %d", typeValues)
	}
	if regionValues != 8 {
		t.Fatalf("expected 8 region values, got %d", regionValues)
	}
	if typeFacet.NameJSON["zh-CN"] != "类型" || typeFacet.NameJSON["en-US"] != "Type" {
		t.Fatalf("unexpected type facet name: %#v", typeFacet.NameJSON)
	}

	// 种子不得把任何商品挂到取值上（挂哪个由站长在后台选）。
	var links int64
	if err := db.Model(&facetdomain.ProductFacetValue{}).Count(&links).Error; err != nil {
		t.Fatalf("count product facet links: %v", err)
	}
	if links != 0 {
		t.Fatalf("seed must not attach products, got %d links", links)
	}

	// 标记必须落库，供后续启动直接跳过。
	var marker settingsstore.SettingRecord
	if err := db.First(&marker, "key = ?", facetSeedMigrationSettingKey).Error; err != nil {
		t.Fatalf("seed marker not written: %v", err)
	}
	if !migrationDone(marker.ValueJSON) {
		t.Fatalf("seed marker should be done, got %v", marker.ValueJSON)
	}
	t.Logf("[自测6] 第一次运行 summary=%s", firstSummary)
	t.Logf("[自测6] 第二次运行 summary=%s", secondSummary)
	t.Logf("[自测6] 幂等差分: facets %d→%d, values %d→%d, summary 相同=%v",
		firstFacets, countSeedFacets(t, db), firstValues, countSeedFacetValues(t, db), firstSummary == secondSummary)
}

// TestEnsureFacetSeedMigrationRestoresSoftDeletedRows 校验软删残留不会挡住重建。
func TestEnsureFacetSeedMigrationRestoresSoftDeletedRows(t *testing.T) {
	db := setupFacetSeedTestDB(t)

	if err := ensureFacetSeedMigration(); err != nil {
		t.Fatalf("first seed run failed: %v", err)
	}
	// 模拟站长把维度软删掉。
	if err := db.Model(&facetdomain.Facet{}).
		Where("slug = ?", "type").
		Update("deleted_at", time.Now().UTC()).Error; err != nil {
		t.Fatalf("soft delete type facet: %v", err)
	}
	// 清除迁移标记，强制重跑（模拟标记丢失后的自愈路径）。
	if err := db.Where("key = ?", facetSeedMigrationSettingKey).
		Delete(&settingsstore.SettingRecord{}).Error; err != nil {
		t.Fatalf("remove seed marker: %v", err)
	}
	if err := ensureFacetSeedMigration(); err != nil {
		t.Fatalf("seed rerun failed: %v", err)
	}

	var facets []facetdomain.Facet
	if err := db.Where("slug = ?", "type").Find(&facets).Error; err != nil {
		t.Fatalf("reload type facet: %v", err)
	}
	if len(facets) != 1 {
		t.Fatalf("expected exactly 1 type facet after rerun, got %d", len(facets))
	}
	if facets[0].DeletedAt != nil {
		t.Fatalf("soft deleted facet must be restored, got deleted_at=%v", facets[0].DeletedAt)
	}
}

func countSeedFacets(t *testing.T, db *gorm.DB) int64 {
	t.Helper()
	var count int64
	if err := db.Model(&facetdomain.Facet{}).Count(&count).Error; err != nil {
		t.Fatalf("count facets: %v", err)
	}
	return count
}

func countSeedFacetValues(t *testing.T, db *gorm.DB) int64 {
	t.Helper()
	var count int64
	if err := db.Model(&facetdomain.FacetValue{}).Count(&count).Error; err != nil {
		t.Fatalf("count facet values: %v", err)
	}
	return count
}

func countSeedValuesOfFacet(t *testing.T, db *gorm.DB, facetID uint) int64 {
	t.Helper()
	var count int64
	if err := db.Model(&facetdomain.FacetValue{}).
		Where("facet_id = ? AND deleted_at IS NULL", facetID).
		Count(&count).Error; err != nil {
		t.Fatalf("count facet values of facet %d: %v", facetID, err)
	}
	return count
}
