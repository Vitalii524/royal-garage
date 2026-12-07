const EMPTY_SERVICE_HISTORY = "У Royal Garage ще немає записів про обслуговування цього автомобіля";
const PUBLIC_FLAGS = [true, "true", 1, "1"];

async function loadListingHistory(db, listing, { includePrivate = false } = {}) {
    const vin = String(listing.vin || "").trim().toUpperCase();
    if (!vin) return null;

    const { rows: [car] } = await db.query(
        "SELECT id, mileage, services FROM garage_cars WHERE owner_id=$1 AND UPPER(TRIM(vin))=$2 LIMIT 1",
        [listing.owner_id, vin]
    );
    if (!car) return null;

    const services = Array.isArray(car.services)
        ? car.services.filter((service) => Boolean(service) && (includePrivate || PUBLIC_FLAGS.includes(service.isPublic)))
        : [];
    return { id: car.id, mileage: car.mileage, services };
}

module.exports = { EMPTY_SERVICE_HISTORY, loadListingHistory };
