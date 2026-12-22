package catalogproductbootstrap

import (
	"errors"

	paymentcontract "github.com/dujiao-next/internal/modules/payment/contract"

	productcontract "github.com/dujiao-next/internal/modules/catalog/product/contract"

	cardsecretcontract "github.com/dujiao-next/internal/modules/cardsecret/contract"
	categorycontract "github.com/dujiao-next/internal/modules/catalog/category/contract"

	cartgormstore "github.com/dujiao-next/internal/modules/cart/infrastructure/gormstore"
	mappingcontract "github.com/dujiao-next/internal/modules/catalog/mapping/contract"
	productapplication "github.com/dujiao-next/internal/modules/catalog/product/application"
	productadmin "github.com/dujiao-next/internal/modules/catalog/product/application/admin"
	productwrite "github.com/dujiao-next/internal/modules/catalog/product/application/write"
	facetapp "github.com/dujiao-next/internal/modules/catalog/product/facet/application"
	facetcontract "github.com/dujiao-next/internal/modules/catalog/product/facet/contract"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"

	"gorm.io/gorm"
)

type memberLevelPriceCleaner interface {
	DeleteByProductInTx(tx *gorm.DB, productID uint) error
}

// ProductStore 是装配层需要的 Product 持久化与事务能力。
type ProductStore interface {
	productcontract.Repository
	Transaction(fn func(tx *gorm.DB) error) error
	BindTx(tx *gorm.DB) productcontract.Repository
}

// SKUStore 是装配层需要的 SKU 持久化与事务绑定能力。
type SKUStore interface {
	productcontract.SKURepository
	BindTx(tx *gorm.DB) productcontract.SKURepository
}

// CardSecretStore 是商品事务所需的卡密库存端口与事务绑定能力。
type CardSecretStore interface {
	cardsecretcontract.Repository
	BindTx(tx *gorm.DB) cardsecretcontract.Repository
}

// CardSecretBatchStore 是商品级联删除所需的卡密批次端口与事务绑定能力。
type CardSecretBatchStore interface {
	cardsecretcontract.BatchRepository
	BindTx(tx *gorm.DB) cardsecretcontract.BatchRepository
}

// MappingStore 是商品级联删除所需的映射持久化与事务能力。
type MappingStore interface {
	mappingcontract.MappingRepository
	BindTx(tx *gorm.DB) mappingcontract.MappingRepository
}

type OrderReader interface {
	CountOrderItemsByProduct(productID uint) (int64, error)
}

// FacetStore 是筛选维度的读写端口：装配层同时把它交给查询与写入两侧。
type FacetStore interface {
	facetcontract.Repository
	facetcontract.ProductValueRepository
	// ValidateFacetValueIDs 校验筛选取值 ID 是否都存在，返回去重后的有效 ID 列表。
	ValidateFacetValueIDs(valueIDs []uint) ([]uint, error)
}

// Dependencies 是 Product 三组应用用例的装配依赖。
type Dependencies struct {
	Products          ProductStore
	SKUs              SKUStore
	CardSecrets       CardSecretStore
	CardSecretBatches CardSecretBatchStore
	Categories        categorycontract.Repository
	MemberLevelPrices memberLevelPriceCleaner
	UserPrices        memberLevelPriceCleaner
	Carts             *cartgormstore.Store
	ProductMappings   MappingStore
	Orders            OrderReader
	PaymentChannels   paymentcontract.ChannelStore
	Facets            FacetStore
}

// Services 是 Product 查询、管理和写入用例的显式集合。
type Services struct {
	Read  *productapplication.Service
	Admin *productadmin.AdminService
	Write *productwrite.WriteService
	Facet *facetapp.Service
}

// productWriteUnitOfWork 将 Product Application 所需端口绑定到同一事务。
type productWriteUnitOfWork struct {
	products      ProductStore
	skus          SKUStore
	cardSecrets   CardSecretStore
	productFacets FacetStore
}

func newProductWriteUnitOfWork(
	products ProductStore,
	skus SKUStore,
	cardSecrets CardSecretStore,
	productFacets FacetStore,
) productwrite.UnitOfWork {
	return &productWriteUnitOfWork{
		products:      products,
		skus:          skus,
		cardSecrets:   cardSecrets,
		productFacets: productFacets,
	}
}

func (unit *productWriteUnitOfWork) WithinTransaction(fn func(repositories productwrite.TransactionRepositories) error) error {
	if fn == nil {
		return nil
	}
	if unit == nil || unit.products == nil {
		return errors.New("product transaction repository is nil")
	}
	return unit.products.Transaction(func(tx *gorm.DB) error {
		var skus productwrite.SKURepository
		if unit.skus != nil {
			skus = unit.skus.BindTx(tx)
		}
		var cardSecrets productwrite.CardSecretStockRepository
		if unit.cardSecrets != nil {
			cardSecrets = unit.cardSecrets.BindTx(tx)
		}
		// 筛选关联必须和商品写入共享同一事务：否则关联行与商品行会分两段提交，
		// 中途失败时留下悬空关联。
		var productFacets productwrite.ProductFacetValueRepository
		if unit.productFacets != nil {
			productFacets = bindFacetWriteTx(unit.productFacets, tx)
		}
		return fn(productwrite.TransactionRepositories{
			Products:    unit.products.BindTx(tx),
			SKUs:        skus,
			CardSecrets: cardSecrets,
			Facets:      productFacets,
		})
	})
}

// productAdminUnitOfWork 将商品级联删除涉及的端口绑定到同一事务。
type productAdminUnitOfWork struct {
	products          ProductStore
	productSKUs       SKUStore
	cardSecrets       CardSecretStore
	cardSecretBatches CardSecretBatchStore
	memberLevelPrices memberLevelPriceCleaner
	userPrices        memberLevelPriceCleaner
	carts             *cartgormstore.Store
	productMappings   MappingStore
	productFacets     FacetStore
}

func newProductAdminUnitOfWork(
	products ProductStore,
	productSKUs SKUStore,
	cardSecrets CardSecretStore,
	cardSecretBatches CardSecretBatchStore,
	memberLevelPrices memberLevelPriceCleaner,
	userPrices memberLevelPriceCleaner,
	carts *cartgormstore.Store,
	productMappings MappingStore,
	productFacets FacetStore,
) productadmin.UnitOfWork {
	return &productAdminUnitOfWork{
		products:          products,
		productSKUs:       productSKUs,
		cardSecrets:       cardSecrets,
		cardSecretBatches: cardSecretBatches,
		memberLevelPrices: memberLevelPrices,
		userPrices:        userPrices,
		carts:             carts,
		productMappings:   productMappings,
		productFacets:     productFacets,
	}
}

func (unit *productAdminUnitOfWork) WithinTransaction(fn func(productadmin.DeleteRepositories) error) error {
	if fn == nil {
		return nil
	}
	if unit == nil || unit.products == nil {
		return errors.New("product transaction repository is nil")
	}
	return unit.products.Transaction(func(tx *gorm.DB) error {
		return fn(productadmin.DeleteRepositories{
			Products:           unit.products.BindTx(tx),
			CardSecrets:        unit.cardSecrets.BindTx(tx),
			CardSecretBatches:  unit.cardSecretBatches.BindTx(tx),
			SKUs:               unit.productSKUs.BindTx(tx),
			MemberLevelPrices:  priceDeleteAdapter{tx: tx, cleaner: unit.memberLevelPrices},
			UserPrices:         priceDeleteAdapter{tx: tx, cleaner: unit.userPrices},
			Carts:              unit.carts.WithTx(tx),
			ProductMappings:    bindMappingDeleteTx(unit.productMappings, tx),
			ProductFacetValues: bindFacetValueDeleteTx(unit.productFacets, tx),
		})
	})
}

func bindMappingDeleteTx(repo MappingStore, tx *gorm.DB) productadmin.ProductMappingDeleteRepository {
	if repo == nil {
		return nil
	}
	return repo.BindTx(tx)
}

// bindFacetWriteTx 把筛选关联写入端口绑定到调用方事务。
//
// 绑定后 ReplaceProductValues 复用外层事务，不会再开嵌套事务
// （嵌套事务在 SQLite 上会与外层写锁互相等待）。
func bindFacetWriteTx(repo FacetStore, tx *gorm.DB) productwrite.ProductFacetValueRepository {
	if repo == nil {
		return nil
	}
	return facetWriteTxAdapter{tx: tx, repo: repo}
}

// facetWriteTxAdapter 在事务内读写商品的筛选取值关联。
type facetWriteTxAdapter struct {
	tx   *gorm.DB
	repo FacetStore
}

func (adapter facetWriteTxAdapter) ValidateFacetValueIDs(valueIDs []uint) ([]uint, error) {
	return adapter.repo.ValidateFacetValueIDs(valueIDs)
}

func (adapter facetWriteTxAdapter) ReplaceProductValues(productID uint, valueIDs []uint) error {
	// 复用事务内的库句柄：直接删+插，不再开新事务。
	if err := adapter.tx.Where("product_id = ?", productID).
		Delete(&facetdomain.ProductFacetValue{}).Error; err != nil {
		return err
	}
	if len(valueIDs) == 0 {
		return nil
	}
	rows := make([]facetdomain.ProductFacetValue, 0, len(valueIDs))
	for _, valueID := range valueIDs {
		rows = append(rows, facetdomain.ProductFacetValue{
			ProductID:    productID,
			FacetValueID: valueID,
		})
	}
	return adapter.tx.Create(&rows).Error
}

// bindFacetValueDeleteTx 把筛选关联清理适配成商品级联删除所需的窄端口。
func bindFacetValueDeleteTx(repo FacetStore, tx *gorm.DB) productadmin.ProductFacetValueDeleteRepository {
	if repo == nil {
		return nil
	}
	return facetTxAdapter{tx: tx, repo: repo}
}

// facetTxAdapter 在事务内清理商品的筛选取值关联。
type facetTxAdapter struct {
	tx   *gorm.DB
	repo FacetStore
}

func (adapter facetTxAdapter) DeleteByProduct(productID uint) error {
	return adapter.tx.Where("product_id = ?", productID).Delete(&facetdomain.ProductFacetValue{}).Error
}

// priceDeleteAdapter 把「事务内删除某商品的价格行」适配成商品级联删除所需的窄端口。
// 会员等级价与用户专属价的清理签名完全一致，共用这一个适配器。
type priceDeleteAdapter struct {
	tx      *gorm.DB
	cleaner memberLevelPriceCleaner
}

func (adapter priceDeleteAdapter) DeleteByProduct(productID uint) error {
	return adapter.cleaner.DeleteByProductInTx(adapter.tx, productID)
}

// New 显式装配 Product 查询、管理和写入用例。
func New(dependencies Dependencies) Services {
	// 筛选维度应用服务同时满足商品侧的筛选解析与关联读写需求。
	var facetService *facetapp.Service
	if dependencies.Facets != nil {
		facetService = facetapp.NewService(dependencies.Facets, dependencies.Facets)
	}
	var facetSelector productapplication.FacetSelector
	var facetReader productapplication.FacetValueReader
	var facetWriter productwrite.ProductFacetValueRepository
	if facetService != nil {
		facetSelector = facetService
		facetReader = facetService
		facetWriter = facetService
	}
	read := productapplication.NewService(productapplication.Options{
		Products:    dependencies.Products,
		Categories:  dependencies.Categories,
		Stock:       dependencies.CardSecrets,
		Facets:      facetSelector,
		FacetValues: facetReader,
	})
	admin := productadmin.NewAdminService(productadmin.Options{
		Products:     dependencies.Products,
		Categories:   dependencies.Categories,
		CardSecrets:  dependencies.CardSecrets,
		Orders:       dependencies.Orders,
		Transactions: newProductAdminUnitOfWork(dependencies.Products, dependencies.SKUs, dependencies.CardSecrets, dependencies.CardSecretBatches, dependencies.MemberLevelPrices, dependencies.UserPrices, dependencies.Carts, dependencies.ProductMappings, dependencies.Facets),
	})
	write := productwrite.NewWriteService(productwrite.Options{
		Products:        dependencies.Products,
		SKUs:            dependencies.SKUs,
		Categories:      dependencies.Categories,
		PaymentChannels: dependencies.PaymentChannels,
		Facets:          facetWriter,
		Transactions:    newProductWriteUnitOfWork(dependencies.Products, dependencies.SKUs, dependencies.CardSecrets, dependencies.Facets),
	})
	return Services{Read: read, Admin: admin, Write: write, Facet: facetService}
}
