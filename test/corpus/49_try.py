def leer_entero(texto):
    try:  # intenta convertir
        return int(texto)
    except ValueError as e:  # no es un número
        print("inválido:", e)
        return None
    # comentario entre cláusulas
    except (TypeError, OverflowError):
        return 0
    else:
        print("nunca")
    finally:  # siempre
        print("listo")


try:
    x = 1 / 0
except ZeroDivisionError:
    x = 0
except:
    raise

try:
    pass
finally:
    pass

try:
    pass
except* ValueError:  # except*: queda opaco
    pass
