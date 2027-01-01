"""Demo data for development. Passwords here are for local demo only."""
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from .models import (Attendance, BudgetLine, BudgetState, Client, ClientPayment, CostCategory, DailyLog, Delivery, DeliveryLine, Expense, LogMaterial, Material, MaterialRate, PaymentMilestone,
                     MaterialRequirement, Notification, POLine, Project, PurchaseOrder, Role, StockMovement, Supplier, Task, TaskDependency, User, VariationOrder)
from .security import hash_password
from .settings_util import today_pk

# (username, full name, role, password, email, mobile)
DEMO_USERS = [
    ("admin", "System Administrator", Role.admin, "Admin@12345", "admin@constructcore.pk", "03001230001"),
    ("director", "Dr. Faisal Mahmood", Role.director, "Director@12345", "faisal.mahmood@constructcore.pk", "03001230002"),
    ("pm", "Usman Ali", Role.project_manager, "Manager@12345", "usman.ali@constructcore.pk", "03001230003"),
    ("supervisor", "Bilal Ahmed", Role.site_supervisor, "Site@12345", "bilal.ahmed@constructcore.pk", "03001230004"),
    ("procurement", "Hamid Khan", Role.procurement, "Store@12345", "hamid.khan@constructcore.pk", "03001230005"),
    ("finance", "Sana Iqbal", Role.finance, "Finance@12345", "sana.iqbal@constructcore.pk", "03001230006"),
]


def seed(db: Session, with_project: bool = True) -> None:
    if db.query(User).count() > 0:
        return
    users = {}
    for username, full_name, role, pw, email, mobile in DEMO_USERS:
        u = User(username=username, full_name=full_name, role=role.value, password_hash=hash_password(pw),
                 email=email, mobile=mobile, approval_status="approved")
        db.add(u)
        users[username] = u
    # one waiting registration, so the approval screen has something to show in a demo
    pending = User(username="kamran.s", full_name="Kamran Siddiqui", role=Role.project_manager.value, password_hash=hash_password("Pending@12345"),
                   email="kamran.siddiqui@example.com", mobile="03211234567", is_active=False, approval_status="pending")
    db.add(pending)
    db.flush()
    db.add(Notification(user_id=users["admin"].id, kind="registration", title="New Project Manager registration",
                        body=f"{pending.full_name} ({pending.email}) asked for a Project Manager account.", link="/approvals"))
    client = None
    if with_project:
        client = Client(name="Al-Noor Developers", company="Al-Noor Developers (Pvt) Ltd", cnic="35202-1234567-1", mobile="03001234567", alt_mobile="03111234567",
                        email="info@alnoor.example.com", address="Office 12, Blue Area, Islamabad", city="Islamabad",
                        notes="Prefers WhatsApp for site updates. Payments are made against approved milestones.", created_by_id=users["pm"].id)
        db.add(client)
        db.flush()
    if with_project:
        p = Project(code="PRJ-2026-001", name="Margalla Heights Residential Block", location="Sector E-11",
                    description="Three-storey residential block with basement parking",
                    planned_start=date(2026, 11, 1), planned_finish=date(2027, 4, 30), manager_id=users["pm"].id,
                    status="active", project_type="Residential", priority="High", client_name="Al-Noor Developers", client_id=client.id,
                    client_contact="03001234567", contract_type="Lump sum", estimated_budget=185_000_000, contract_value=210_000_000,
                    address="Plot 12, Street 5, Sector E-11", city="Islamabad", area_sqft=24000, floors=3)
        db.add(p)
        db.flush()
        spec = [("1.1", "Site preparation", (2026, 11, 1), (2026, 11, 15)),
                ("1.2", "Excavation and foundation", (2026, 11, 16), (2026, 12, 31)),
                ("1.3", "Ground floor structure", (2027, 1, 1), (2027, 1, 31)),
                ("1.4", "First floor structure", (2027, 2, 1), (2027, 2, 28)),
                ("1.5", "Brickwork and plaster", (2027, 3, 1), (2027, 3, 31)),
                ("1.6", "Finishing and handover", (2027, 4, 1), (2027, 4, 30))]
        tasks = []
        for wbs, name, s, f in spec:
            t = Task(project_id=p.id, wbs_code=wbs, name=name, planned_start=date(*s), planned_finish=date(*f),
                     assigned_to_id=users["supervisor"].id)
            db.add(t)
            tasks.append(t)
        db.flush()
        for a, b in zip(tasks, tasks[1:]):
            db.add(TaskDependency(project_id=p.id, predecessor_id=a.id, successor_id=b.id))
        db.flush()
        seed_modules(db, users, p, tasks)
    db.commit()


def seed_modules(db: Session, users: dict, project: Project, tasks: list) -> None:
    """Demo records for site operations, procurement and finance, so every screen has something to show."""
    today = today_pk()
    ago = lambda n: today - timedelta(days=n)
    now = datetime.now(timezone.utc)
    pm, sup, proc, fin, adm = users["pm"], users["supervisor"], users["procurement"], users["finance"], users["admin"]

    cement = Material(name="Cement (50 kg bag)", unit="bag", reorder_level=300)
    steel = Material(name="Steel rebar", unit="ton", reorder_level=5)
    sand = Material(name="Sand", unit="cft", reorder_level=800)
    crush = Material(name="Crush stone", unit="cft", reorder_level=800)
    bricks = Material(name="Bricks (first class)", unit="1000 pcs", reorder_level=5)
    db.add_all([cement, steel, sand, crush, bricks])
    cats = {n: CostCategory(name=n) for n in ["Materials", "Labour", "Equipment and machinery", "Subcontractors", "Site overheads", "Permits and fees"]}
    db.add_all(cats.values())
    s1 = Supplier(name="Fauji Cement Dealers", contact_person="Imran Butt", phone="051 5551234", email="sales@faujicement.example.com", city="Rawalpindi",
                  address="Adamjee Road, Saddar", materials_text="Cement")
    s2 = Supplier(name="Rawalpindi Steel Traders", contact_person="Naveed Khan", phone="0333 5557788", email="orders@rwpsteel.example.com", city="Rawalpindi",
                  address="Steel Market, Peshawar Road", materials_text="Steel rebar")
    s3 = Supplier(name="Margalla Building Materials", contact_person="Tariq Mehmood", phone="0345 5559900", city="Islamabad", address="I-9 Industrial Area",
                  materials_text="Sand, crush stone, bricks")
    db.add_all([s1, s2, s3])
    db.flush()

    history = {cement: [(75, 1380), (45, 1420), (20, 1450), (3, 1525)], steel: [(75, 238000), (45, 242000), (20, 247000), (3, 252500)],
               sand: [(40, 62), (3, 64)], crush: [(40, 118), (3, 120)], bricks: [(40, 14500), (3, 14800)]}
    for m, rows in history.items():
        for d, r in rows:
            db.add(MaterialRate(material_id=m.id, rate=r, rate_date=ago(d), source="Local dealer quotation" if m in (cement, steel) else "Market visit", entered_by_id=proc.id))
    for m, q in [(cement, 12000), (steel, 150), (sand, 40000), (crush, 30000), (bricks, 220)]:
        db.add(MaterialRequirement(project_id=project.id, material_id=m.id, planned_qty=q))

    po1 = PurchaseOrder(number=f"PO-{today.year}-001", project_id=project.id, supplier_id=s1.id, status="part_delivered", order_date=ago(14), expected_date=ago(6), created_by_id=proc.id)
    po2 = PurchaseOrder(number=f"PO-{today.year}-002", project_id=project.id, supplier_id=s2.id, status="ordered", order_date=ago(5), expected_date=today + timedelta(days=9), created_by_id=proc.id)
    po3 = PurchaseOrder(number=f"PO-{today.year}-003", project_id=project.id, supplier_id=s3.id, status="draft", order_date=today, expected_date=today + timedelta(days=15), created_by_id=proc.id)
    db.add_all([po1, po2, po3]); db.flush()
    l1 = POLine(po_id=po1.id, material_id=cement.id, quantity=5000, unit_rate=1420)
    l2 = POLine(po_id=po2.id, material_id=steel.id, quantity=40, unit_rate=247000)
    db.add_all([l1, l2, POLine(po_id=po3.id, material_id=sand.id, quantity=6000, unit_rate=62), POLine(po_id=po3.id, material_id=crush.id, quantity=4000, unit_rate=118)])
    db.flush()
    d1 = Delivery(po_id=po1.id, delivery_date=ago(4), challan_no="CH-2231", notes="First truckload", received_by_id=proc.id)
    db.add(d1); db.flush()
    db.add(DeliveryLine(delivery_id=d1.id, po_line_id=l1.id, quantity=3000, condition="good"))
    db.add(StockMovement(project_id=project.id, material_id=cement.id, kind="receipt", quantity=3000, ref_type="delivery", ref_id=d1.id, user_id=proc.id))

    t1, t2 = tasks[0], tasks[1]
    db.add(Attendance(project_id=project.id, task_id=t1.id, user_id=sup.id, att_date=ago(3), trade="Masons", workers_present=8, hours=8))
    db.add(Attendance(project_id=project.id, task_id=t1.id, user_id=sup.id, att_date=ago(3), trade="Labour", workers_present=20, hours=8))
    log1 = DailyLog(project_id=project.id, task_id=t1.id, user_id=sup.id, log_date=ago(3), progress_percent=60, previous_percent=0,
                    description="Site cleared and levelled. Boundary wall marked out and temporary store built.", status="verified", flags=["No photo is attached."], quality="flagged",
                    verified_by_id=pm.id, verified_at=now - timedelta(days=2), created_at=now - timedelta(days=3), updated_at=now - timedelta(days=2))
    log2 = DailyLog(project_id=project.id, task_id=t1.id, user_id=sup.id, log_date=ago(1), progress_percent=85, previous_percent=60,
                    description="Levelling completed on the east side. Water line connected.", status="submitted", quality="flagged",
                    flags=["Progress was reported but no workers were recorded for this day.", "No photo is attached."], created_at=now - timedelta(hours=20), updated_at=now - timedelta(hours=20))
    log3 = DailyLog(project_id=project.id, task_id=t2.id, user_id=sup.id, log_date=ago(2), progress_percent=15, previous_percent=0, description="Excavation started.",
                    status="returned", quality="flagged", flags=["No photo is attached."], review_comment="Please attach a photo and say how many workers were on site.",
                    created_at=now - timedelta(days=2), updated_at=now - timedelta(days=1))
    db.add_all([log1, log2, log3]); db.flush()
    db.add(LogMaterial(log_id=log1.id, material_id=cement.id, quantity=120))
    db.add(StockMovement(project_id=project.id, material_id=cement.id, kind="consumption", quantity=-120, ref_type="daily_log", ref_id=log1.id, user_id=pm.id))
    t1.percent_complete, t1.status, t1.actual_start = 60, "in_progress", ago(3)

    for name, amt in [("Materials", 85_000_000), ("Labour", 40_000_000), ("Equipment and machinery", 15_000_000), ("Subcontractors", 25_000_000), ("Site overheads", 12_000_000), ("Permits and fees", 3_000_000)]:
        db.add(BudgetLine(project_id=project.id, category_id=cats[name].id, amount=amt))
    db.add(BudgetState(project_id=project.id, locked=True, locked_by_id=fin.id, locked_at=now - timedelta(days=12)))
    # client instalments: the contract is PKR 210,000,000 and the advance has arrived
    ms = [PaymentMilestone(project_id=project.id, title=t, due_date=d, amount=a, created_by_id=fin.id) for t, d, a in
          [("Advance on signing", ago(14), 42_000_000), ("After foundation", today + timedelta(days=45), 63_000_000), ("After grey structure", today + timedelta(days=130), 63_000_000), ("On handover", today + timedelta(days=165), 42_000_000)]]
    db.add_all(ms); db.flush()
    db.add(ClientPayment(project_id=project.id, milestone_id=ms[0].id, received_date=ago(13), amount=42_000_000, method="bank", reference="Bank transfer 88213", created_by_id=fin.id))
    for d, cat, amt, vendor, ref in [(20, "Permits and fees", 3_000_000, "CDA", "CDA-7781"), (8, "Materials", 4_260_000, "Fauji Cement Dealers", "PO-%d-001" % today.year),
                                     (5, "Labour", 1_850_000, "Weekly payroll", "WK-44"), (4, "Equipment and machinery", 650_000, "Excavator hire", "INV-118"), (2, "Site overheads", 380_000, "Temporary store and fencing", "INV-121")]:
        db.add(Expense(project_id=project.id, category_id=cats[cat].id, expense_date=ago(d), amount=amt, vendor=vendor, reference=ref, created_by_id=fin.id))
    db.add_all([
        VariationOrder(number=f"VO-{today.year}-001", project_id=project.id, title="Client-requested marble flooring upgrade", description="Upgrade of lobby and stairs flooring.",
                       reason="Client request", cost_impact=3_100_000, time_impact_days=0, status="approved", created_by_id=pm.id, decided_by_id=users["director"].id,
                       decided_at=now - timedelta(days=6), decision_note="Approved against the client's written request."),
        VariationOrder(number=f"VO-{today.year}-002", project_id=project.id, title="Additional basement waterproofing", description="Extra membrane and drainage layer after the soil report.",
                       reason="Soil test shows a high water table", cost_impact=2_400_000, time_impact_days=6, status="submitted", created_by_id=pm.id),
        VariationOrder(number=f"VO-{today.year}-003", project_id=project.id, title="Extra parking bay", description="One extra bay on the north side.", reason="Client request",
                       cost_impact=0, time_impact_days=0, status="draft", created_by_id=pm.id)])
    msg = "Cement (50 kg bag) is up 5.2% (PKR 1,450 to PKR 1,525 per bag). Estimated effect on quantities not yet ordered: PKR +525,000."
    for uid in (pm.id, fin.id):
        db.add(Notification(user_id=uid, kind="price", title="Price alert: Cement (50 kg bag) +5.2%", body=msg, link="/rates"))
    db.add(Notification(user_id=sup.id, kind="delivery", title="Material delivered: please confirm receipt", body=f"{po1.number} for {project.name} was recorded as delivered.", link="/receipts"))
    db.add(Notification(user_id=pm.id, kind="log", title="New daily log (flagged)", body="Bilal Ahmed reported 85% on Site preparation (Margalla Heights Residential Block).", link="/logs/review"))
