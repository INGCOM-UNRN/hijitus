# Movimientos de una cuenta

saldo = 100
movimientos = [("deposito", 500), ("deposito", 1500), ("deposito", 500)]
for tipo, monto in movimientos:
    if tipo == "deposito":
        saldo += monto
    elif monto > saldo:
        print(f"Fondos insuficientes para extraer {monto}")
    else:
        saldo -= monto
print(f"Saldo final: {saldo}")
