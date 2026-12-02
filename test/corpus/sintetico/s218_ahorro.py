meta=30000
ahorro_mensual = 750
saldo=0
meses=0
while saldo < meta:
    saldo=saldo + ahorro_mensual
    meses = meses + 1
print(f"Llegás a la meta en {meses} meses")
